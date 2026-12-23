// Writes wrangler.local.toml: the same configuration without the site's own domain. With a custom domain in the
// configuration, `wrangler dev` presents every local request as that domain, which breaks everything that looks at
// the address (the localhost-only test login, the origin check, the redirect address for login).
import fs from 'node:fs';

const config = fs.readFileSync('wrangler.toml', 'utf8').split('\n').filter((line) => !line.startsWith('routes = '));
fs.writeFileSync('wrangler.local.toml', config.join('\n'));
