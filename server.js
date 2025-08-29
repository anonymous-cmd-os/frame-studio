const express = require('express');
const multer  = require('multer');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }); // 10MB limit
const app = express();
app.use(express.json());

// simple orders file
const ORDERS_FILE = path.join(__dirname, 'orders.json');

function saveOrderRecord(record){
  let arr = [];
  try { arr = JSON.parse(fs.readFileSync(ORDERS_FILE,'utf8')||'[]'); } catch(e){ arr = []; }
  arr.push(record);
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(arr, null, 2));
}

// create transporter from env
function createTransporter(){
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if(!host || !user || !pass) return null;
  return nodemailer.createTransport({
    host, port,
    secure: port === 465,
    auth: { user, pass }
  });
}

app.post('/api/order', upload.single('a4Image'), async (req, res) => {
  try {
    const payloadRaw = req.body.payload || '{}';
    const payload = JSON.parse(payloadRaw);
    // Build an orderId if none
    const orderId = payload.orderId || ('ord-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,9));
    // Summary text
    let cartText = '';
    try {
      const cart = Array.isArray(payload.cart) ? payload.cart : (payload.order?.cart || []);
      cartText = cart.map(i => `${i.qty || 1} x ${i.name} @ ₹${i.price || 0} = ₹${(i.qty||1)*(i.price||0)}`).join('\n');
    } catch(e){ cartText = JSON.stringify(payload.cart || payload.order?.cart || []); }

    const address = payload.address || payload.order?.address || {};
    const bodyText = `\nNew order received (FrameStudio)\n\nOrder ID: ${orderId}\nDate: ${new Date().toISOString()}\n\nShipping address:\nName: ${address.firstName || ''} ${address.lastName || ''}\nMobile: ${address.mobile || ''}\nAlternative: ${address.altMobile || ''}\nHouseNo/Street: ${address.houseNo || ''} ${address.street || ''}\nLandmark: ${address.landmark || ''}\nCity/Town: ${address.city || ''}, District: ${address.district || ''}, State: ${address.state || ''}, Pincode: ${address.pincode || ''}\n\nCart:\n${cartText}\n\nNotes:\n${payload.note || payload.order?.note || ''}\n\n-- end of message\n`;

    // send mail
    const transporter = createTransporter();
    let mailResult = { sent: false };
    if(transporter){
      const attachments = [];
      if(req.file){
        attachments.push({ filename: req.file.originalname || 'a4-image.jpg', content: req.file.buffer, contentType: req.file.mimetype });
      }
      const mailOptions = {
        from: process.env.FROM_EMAIL || process.env.SMTP_USER,
        to: 'yaduvanshiboy26@gmail.com',
        subject: `FrameStudio Order ${orderId}`,
        text: bodyText,
        attachments
      };
      mailResult = await transporter.sendMail(mailOptions);
    } else {
      console.warn('SMTP not configured; skipping email send. Set SMTP_HOST/SMTP_USER/SMTP_PASS to enable emailing.');
    }

    // persist order on server
    const record = {
      orderId,
      payload,
      createdAt: new Date().toISOString(),
      emailed: !!transporter,
      mailInfo: transporter ? (mailResult && mailResult.messageId ? { messageId: mailResult.messageId } : {}) : { reason: 'no-smtp' }
    };
    saveOrderRecord(record);

    res.json({ ok: true, orderId, sent: !!transporter });
  } catch(err){
    console.error('Order handling error', err);
    res.status(500).json({ ok: false, error: err.message || String(err) });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=> console.log(`FrameStudio server listening on ${PORT}. POST /api/order to create orders.`));
