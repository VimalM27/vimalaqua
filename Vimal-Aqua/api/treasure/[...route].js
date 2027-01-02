// PUBLIC Treasure Hunt API (guest-friendly). One Vercel function for /api/treasure/*.
// No secrets are ever returned. All state lives in Supabase and is reached only through server-side RPCs.
const { handle } = require('../../server/treasure/public');
module.exports = (req, res) => handle(req, res);
