/**
 * api/send-whatsapp.js
 * Endpoint serverless opcional para reenviar las consultas de la portada
 * al WhatsApp de Aurora Stays mediante la API oficial de Meta (Cloud API).
 *
 * Variables de entorno requeridas (en Vercel / Netlify / servidor Node):
 *   WHATSAPP_TOKEN          -> Token de acceso de WhatsApp Cloud API
 *   WHATSAPP_PHONE_NUMBER_ID-> ID del número de teléfono de WhatsApp Business
 *   WHATSAPP_TO_NUMBER      -> Tu número destino, solo dígitos con código de país
 *                              (ej. 51987654321)
 *
 * El token jamás se envía al navegador. El número destino se toma solo del
 * entorno para evitar que el endpoint sea usado para enviar a terceros.
 *
 * Despliegue rápido en Vercel:
 *   1. Sube este repositorio a Vercel (o ejecuta `vercel` en esta carpeta).
 *   2. Configura las 3 variables de entorno en Project Settings → Environment Variables.
 *   3. Copia la URL pública https://<tu-app>.vercel.app/api/send-whatsapp
 *      en window.AURORA_WHATSAPP.endpoint dentro de index.html y pon enabled: true.
 */

const GRAPH_API_VERSION = 'v21.0';
const rateLimit = new Map(); // best-effort por instancia serverless

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  }

  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const toNumber = (process.env.WHATSAPP_TO_NUMBER || '').replace(/\D/g, '');

  if (!token || !phoneNumberId || !toNumber) {
    return res.status(500).json({ ok: false, error: 'Faltan variables de entorno de WhatsApp' });
  }

  // Limite básico anti-spam (5 consultas cada 10 minutos por IP)
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const hits = (rateLimit.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  if (hits.length >= 5) {
    return res.status(429).json({ ok: false, error: 'Demasiados mensajes, intenta más tarde' });
  }
  hits.push(now);
  rateLimit.set(ip, hits);

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  body = body || {};

  const name = String(body.name || '').trim().slice(0, 80) || 'Visitante';
  const phone = String(body.phone || '').trim().slice(0, 40) || 'No indicado';
  const message = String(body.message || '').trim().slice(0, 600);
  if (!message) return res.status(400).json({ ok: false, error: 'El mensaje está vacío' });

  const text = [
    '🏨 Aurora Stays · Nueva consulta web',
    'Nombre: ' + name,
    'Contacto: ' + phone,
    '',
    message
  ].join('\n');

  try {
    const response = await fetch(`https://graph.facebook.com/${GRAPH_API_VERSION}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toNumber,
        type: 'text',
        text: { body: text }
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[WhatsApp] Error de Meta:', response.status, data);
      return res.status(502).json({
        ok: false,
        error: data.error?.message || ('Meta respondió HTTP ' + response.status)
      });
    }

    return res.status(200).json({ ok: true, messageId: data.messages?.[0]?.id || null });
  } catch (err) {
    console.error('[WhatsApp] Error de red:', err);
    return res.status(502).json({ ok: false, error: 'No se pudo contactar a WhatsApp' });
  }
};
