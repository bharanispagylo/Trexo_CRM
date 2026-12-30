// The web app's address for links in emails (Sign in, View Item, ...), for the environment this server runs in,
// so a dev server never sends people to production and production never sends them to dev.
//   1. APP_URL, when set: the address for this environment, written by hand (set it per environment in Vercel)
//   2. Vercel preview deployments (dev and other branches): the branch's own address, which stays the same
//      from deployment to deployment, else this deployment's address
//   3. Running on your own computer (NODE_ENV=development): http://localhost:3000
//   4. FRONTEND_URL, the older setting
//   5. Vercel production: the project's production domain
//   6. https://crm.spagylo.com
const PRODUCTION_URL = 'https://crm.spagylo.com';
const LOCAL_URL = 'http://localhost:3000';

const clean = value => String(value || '').trim().replace(/\/+$/, '');
const withScheme = host => (host && !/^https?:\/\//i.test(host) ? `https://${host}` : host);

function getAppUrl(env = process.env) {
  const explicit = clean(env.APP_URL);
  if (explicit) return explicit;
  const onVercel = Boolean(env.VERCEL);
  if (onVercel && env.VERCEL_ENV && env.VERCEL_ENV !== 'production') {
    const preview = withScheme(clean(env.VERCEL_BRANCH_URL || env.VERCEL_URL));
    if (preview) return preview;
  }
  const isLocal = !onVercel && ['development', 'dev'].includes(String(env.NODE_ENV || '').toLowerCase());
  if (isLocal) return LOCAL_URL;
  const configured = clean(env.FRONTEND_URL);
  if (configured) return configured;
  if (onVercel) {
    const production = withScheme(clean(env.VERCEL_PROJECT_PRODUCTION_URL));
    if (production) return production;
  }
  return PRODUCTION_URL;
}

// A link to a page of the app, e.g. appLink('/tasks/12')
const appLink = (path = '') => `${getAppUrl()}${path && !path.startsWith('/') ? '/' : ''}${path}`;

module.exports = { getAppUrl, appLink, PRODUCTION_URL };
