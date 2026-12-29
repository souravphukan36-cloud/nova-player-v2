const fs = require('fs');
const https = require('https');
const token = process.env.TELEGRAM_BOT_TOKEN || '';
if (!token) throw new Error('Set TELEGRAM_BOT_TOKEN env var');
https.get(`https://api.telegram.org/bot${token}/getUpdates?offset=-5`, (res) => {
  let data = '';
  res.on('data', c => data += c);
  res.on('end', () => {
    console.log(data.slice(0, 500));
  });
}).on('error', e => console.error(e));
