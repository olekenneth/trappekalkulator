# Trappekalkulator / Stair Calculator

Regn ut en trapp fra målene du har: høyde, og lengde hvis du vet den. Kalkulatoren foreslår antall opptrinn, viser
alternativene, kontrollerer mot TEK17 og gir det du trenger ved saga. Norsk og engelsk.

A stair calculator that starts from what you can measure (the rise, and the run if you know it), suggests the number
of risers, checks the stair against the Norwegian building code (TEK17) and gives the numbers needed at the saw.

## Hva den gjør

- **Tre måter å begynne på:** høyde og lengde, bare høyde (lengden følger av trappeformelen), eller vange og vinkel.
- **Antall opptrinn foreslås**, og alternativene vises side om side. Er det for lite plass, sier den hvor lang trappen minst må være.
- **Øverste trinn:** gulvet som øverste trinn (ett inntrinn færre enn opptrinn) eller øverste trinn i flukt (vanlig på terrasse).
- **Kontroll mot TEK17 § 12-14:** trappeformelen (2 × opptrinn + inntrinn = 600–640 mm), inntrinn ≥ 250 mm, bredde etter
  type trapp, repos over 3,3 m. Utetrapper får råd i stedet for krav. Kontrollen er veiledende.
- **Vange og kapping:** avstand mellom trinnene langs vangen, kappvinkler, nederste opptrinn, emnelengde, hva som er igjen under hakkene.
- **Trappeåpning:** oppgi takhøyden nede, og få lengden på hullet i etasjeskillet.
- **Lenke = trappen:** alt står i adressen. Gamle lenker (`?c=330&a=30&steps=10`) åpner fortsatt samme trapp.
- **Konto (valgfritt):** logg inn med [Trygwe](https://login.trygwe.no) (passnøkkel, ingen e-post) og lagre trapper som utkast.
- **Pro (99 kr per trapp, engangskjøp):** arbeidstegning i PDF (trappen i målestokk, oppmerking av vangen, kappliste,
  kontroll), verkstedark og trinnmal 1:1 for én lagret trapp. Betaling med Stripe.

Kalkulatoren, kontrollen, tegningen og deling med lenke er gratis og krever ingen konto. Selve siden kan ikke
skrives ut (den blir blank på papir); papirutgaven er arbeidstegningene.

## Oppbygging

```
src/core/stair.js      regnekjernen: rene funksjoner, alt i millimeter
src/core/urlstate.js   trappen som query-streng, og vask av inndata (brukes også av Workeren)
src/pdf/build.js       PDF-ene (jsPDF, vektor); lastes bare når tegningene er kjøpt for trappen
src/                   siden (React + Vite)
worker/                Cloudflare Worker: /auth (Trygwe, OIDC), /api (konto, utkast, kjøp), /stripe/webhook
worker/store.js        lageret: én Durable Object med SQLite
public/vilkar.html     vilkår og personvern
scripts/stripe-setup.mjs   lager produkt, pris, mva-sats og webhook hos Stripe
tests/unit, tests/e2e  Vitest og Playwright
```

Én Worker leverer både filene og API-et, så innloggingen er en vanlig førsteparts-cookie. Statiske filer leveres uten
at Worker-koden kjører, og en besøkende som aldri har logget inn gjør ingen kall til API-et.

Lageret er en SQLite-basert Durable Object i stedet for D1: Cloudflare-kontoen har brukt opp de ti gratis
D1-databasene, og en Durable Object med SQLite er også gratis. Den ligger i EU (`STORE_JURISDICTION`).

PDF-ene lages i nettleseren. Tegningene kjøpes for ett lagret utkast; serveren avgjør om de er åpne for trappen på
skjermen, og først da hentes PDF-koden. Målene kan justeres etter kjøpet, men mer enn 10 cm endring i høyden regnes
som en annen trapp. Koden er åpen, så dette er en bom, ikke en kopisperre.

## Utvikling

```bash
npm install
npm run dev        # bare siden (uten konto), http://localhost:5173
npm test           # enhetstester for regnekjernen
npm run test:e2e   # Playwright mot bygget Worker (wrangler dev) og falske utgaver av Trygwe og Stripe
npm run lint
```

Nettlesertestene kaller ingenting utenfor maskinen: `tests/e2e/fake-idp.mjs` står inn for både login.trygwe.no
(samme endepunkter og kontroller som en klient er avhengig av) og Stripe (priser, Checkout-økter og en «betalingsside»).
`/auth/dev` er en testinnlogging som bare finnes når `DEV_LOGIN=1` og adressen er localhost.

## Drift

- Worker `trappekalkulator` på `https://trappekalkulator.stengttunnel.workers.dev`. Deploy: `npm run build && npx wrangler deploy`.
- Variabler står i `wrangler.toml`. Hemmeligheter (`wrangler secret put`): `OIDC_CLIENT_SECRET`, `SESSION_SECRET`,
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
- OIDC-klient `trappekalkulator` hos login.trygwe.no, med returadresser for workers.dev, staircalc.com og trappekalkulator.no.
- Stripe: produkt merket `metadata.product = trappekalkulator-pro`, pris med oppslagsnøkkel `trappekalkulator_pro_stair`.
  Stripe-kontoen deles med andre produkter; ingenting uten merket røres. Oppsett:
  `node scripts/stripe-setup.mjs --key-file <nøkkelfil> --out <env-fil> --api <adressen til nettstedet>`.
  Prisen står i `src/config.js`. `PRO = "off"` i `wrangler.toml` stenger kjøpet.
- Domenene staircalc.com og trappekalkulator.no peker foreløpig til den gamle utgaven på GitHub Pages. De flyttes ved å
  legge sonen i Cloudflare og gi Workeren domenet (`routes` med `custom_domain = true`); deretter må adressen i Stripes
  webhook og adressen for slettehendelser hos Trygwe byttes til domenet.

Kjøp i Stripes testmodus teller bare så lenge Workeren har testnøkkelen. Kjent begrensning: betaler noen og sletter
utkastet eller kontoen før Stripe har meldt fra, åpnes ingenting (Workeren logger økten); det må refunderes for hånd.

## TEK17

Tallene er hentet fra forskriftsteksten og veiledningen (lest 23.12.2026):
[§ 12-14 Trapp](https://www.dibk.no/regelverk/byggteknisk-forskrift-tek17/12/iii/12-14) og § 12-15 Utforming av rekkverk.
Kalkulatoren kontrollerer bare det som kan regnes ut fra målene. Håndløper, rekkverk, fri høyde, repos og sklisikkerhet
må vurderes i tillegg. Research og plan: [`docs/plan.md`](docs/plan.md).
