import app from './app.js';

const PORT = Number(process.env.PORT || 3000);
const ALLOWED_DOMAIN = (process.env.ALLOWED_EMAIL_DOMAIN || 'suwon.ac.kr').toLowerCase().trim();

app.listen(PORT, () => {
  console.log(`Suwon Petition Server running at http://localhost:${PORT}`);
  console.log(`Allowed domain: @${ALLOWED_DOMAIN} | Mail mode: ${process.env.MAIL_MODE || 'dev'}`);
});
