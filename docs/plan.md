# Plan: Trappekalkulator 2

Skrevet 23.12.2026. Hver fase testes (Vitest for regnekjernen, Playwright for siden) og committes når den virker.
Ingen push til `main` før domenet er flyttet: en push deployer til GitHub Pages (staircalc.com), som ikke har noen server.

## Research: hva folk trenger når de skal beregne en trapp

Kilder: TEK17 § 12-14 og § 12-15 med veiledning (dibk.no), DiBKs «Spørsmål og svar om trapp» (11.12.2026) og Trappesjekk,
tråder på byggebolig.no, byggeguider (Talgo, Bergene Holm, Trex) og andre kalkulatorer (StepCalc, Stairs Lab, StairCalc m.fl.).

1. **De starter med høyden, ikke med vangen.** Folk måler høyde fra ferdig gulv til ferdig gulv (eller bakke til terrasse) og
   lengden de har til rådighet. Dagens kalkulator spør om vangelengde og vinkel, som er det man vil ha *ut*.
2. **Antall opptrinn skal foreslås.** Høyden deles på et helt antall like opptrinn; folk vil se alternativene side om side
   («14 eller 15 opptrinn?») og hvilket som er best.
3. **Trappeformelen.** 2 × opptrinn + inntrinn = 620 ± 20 mm er det folk kjenner og det veiledningen til TEK17 bruker.
   Dagens kontroll («opptrinn 170–210 mm») finnes ikke i TEK17 og må rettes.
4. **Ett trinn færre enn opptrinn.** Når øverste nivå er gulvet, er det n − 1 inntrinn. På terrassetrapper legges ofte øverste
   trinn i flukt med terrassen (n inntrinn). Dette er den vanligste feilkilden og må være et valg.
5. **Øvrige TEK17-krav som kan regnes:** inntrinn ≥ 250 mm, bredde (0,80 m i boenhet, 0,90 m ellers, 1,10 m hovedtrapp for flere
   boenheter), fri høyde (2,0 m i boenhet, ellers 2,1 m), repos ved mer enn 3,3 m høydeforskjell, håndløper 0,8–0,9 m,
   rekkverk ≥ 0,9 m, åpninger ≤ 0,10 m.
6. **Utetrapp er slakere.** Råd fra forum og byggeguider: opptrinn 140–180 mm, skrittlengde 620–660 mm, 17–30°.
7. **Det man trenger ved saga:** vangelengde, kappvinkler, merker langs vangen (kumulative, så avrundingsfeil ikke hoper seg
   opp), at nederste opptrinn kappes ned med trinntykkelsen, om vangeemnet er bredt nok, og en kappliste.
8. **Hull i etasjeskillet og fri høyde:** hvor lang må trappeåpningen være?
9. **Ta det med seg:** lagre prosjektet, dele lenke, og en ryddig arbeidstegning på papir i verkstedet.

## Arkitektur

- Én Cloudflare Worker `trappekalkulator` (gratisnivå): Vite-bygget som statiske filer, og `/api/*`, `/auth/*`, `/stripe/*`.
  Samme opphav, så innloggingen er en vanlig førsteparts-cookie.
- Lager: én SQLite-basert Durable Object (kontoen har brukt opp de 10 D1-databasene på gratisnivået).
  Tabeller: brukere, utkast, kjøp, behandlede Stripe-hendelser.
- Innlogging: OIDC mot login.trygwe.no (klient `trappekalkulator`). Trygwe gir bare en `sub`; vi lagrer ikke navn eller e-post.
- Betaling: Stripe Checkout, engangsbeløp «Trappekalkulator Pro» på 99 kr inkl. mva. per trapp, ingen abonnement.
  Kjøpet åpner tegningene for ett lagret utkast (webhook og retur fra Checkout). Bygges og testes i Stripes testmodus; eieren sier ja før live.
- PDF lages i nettleseren (jsPDF, vektor). Serveren avgjør om tegningene er kjøpt for trappen; PDF-koden lastes først da. Koden er åpen,
  så sperren er en ærlig bom, ikke en kopisperre.
- Kjøres først på `trappekalkulator.stengttunnel.workers.dev`. Domenene (staircalc.com, trappekalkulator.no) ligger hos
  Domeneshop og peker til GitHub Pages; flytting krever at eieren bytter navnetjenere.

## Faser

| Fase | Innhold | Test |
|------|---------|------|
| 0 | Testoppsett (Vitest, Playwright), Worker-skjelett med statiske filer og Durable Object | bygg, helsesjekk |
| 1 | Ny regnekjerne og ny side: høyde + lengde inn, automatisk antall opptrinn, alternativer, riktig TEK17-kontroll med bygningstype, vange og kappdata, tegning med trinn; gamle lenker (`c`, `a`, `steps`) virker fortsatt; norsk og engelsk | enhetstester, Playwright |
| 2 | Innlogging med Trygwe, utkast: lagre, liste, åpne, gi navn, slette | Playwright mot lokal Worker med falsk innloggingstjener |
| 3 | Detaljert PDF (arbeidstegning i målestokk, vangeoppmerking, kappliste, kontroll) og utskriftsvarianter (verkstedark, trinnmal 1:1) | Playwright: PDF lastes ned og inneholder riktige tall |
| 4 | Betaling med Stripe: Checkout, webhook, Pro på kontoen, bom foran PDF | Playwright + signert webhook; Checkout i testmodus |
| 5 | Vilkår og personvern, deploy til workers.dev, sjekk i drift, README | røyktest i drift |

## Valg som er tatt

- Pro kjøpes per trapp for 99 kr (eierens valg 23.12.2026; første utgave var 49 kr for hele kontoen). Kjøpet følger
  det lagrede utkastet. Målene kan justeres etterpå; mer enn 10 cm endring i høyden regnes som en annen trapp.
- Gratis: kalkulator, kontroll, tegning og deling med lenke. Vanlig utskrift av siden er fjernet (eierens valg
  23.12.2026): siden blir blank på papir, og papirutgaven er arbeidstegningene.
- Alle mål lagres i millimeter; enheten (cm/mm) er bare visning.
- Kontrollen er veiledende og sier det selv. Tallene er hentet fra forskriftsteksten, med paragraf ved hvert punkt.

## Status 23.12.2026

Alle fasene er gjennomført og committet hver for seg. 25 enhetstester og 29 nettlesertester er grønne.

- Deployet til `https://trappekalkulator.stengttunnel.workers.dev` med Stripe i testmodus.
- Sjekket mot ekte tjenester: Trygwe viser innloggingssiden for klienten «Trappekalkulator»; et kjøp med testkort
  gjennom Stripes Checkout ga Pro (lokal Worker mot Stripes testmodus); webhooken i drift godtar riktig signatur,
  avviser feil signatur og henter økten fra Stripe.
- Ikke sjekket: innlogging med ekte passnøkkel i drift (Turnstile hos Trygwe stopper automatiserte nettlesere), og
  dermed heller ikke lagring og kjøp med en ekte konto i drift. Det samme er testet lokalt mot stedfortredere.
- GitHub Pages-deployen (`.github/workflows/deploy.yml`) er fjernet: en push skal ikke legge ut en side uten server.
  staircalc.com viser den gamle utgaven til domenet flyttes.

Forbedringer funnet under testing og rettet: mm-inndata ble lest som cm; kontrollen brukte et opptrinnsintervall som
ikke finnes i TEK17; siden fløt over på mobil; når ingen løsning passer, sier den nå hvor lang trappen minst må være.

Senere, om det blir etterspurt: trapp med repos og svingt trapp (L/U), DXF-eksport, spileavstand som eget verktøy.

## Flytting av domenet (eieren sa ja 23.12.2026)

1. Sonene staircalc.com og trappekalkulator.no legges i Cloudflare med dagens DNS-oppføringer.
2. Eieren bytter navnetjenere hos Domeneshop.
3. Når sonene er aktive: Workeren får staircalc.com som eget domene; trappekalkulator.no og www videresendes dit.
4. Stripe live: `scripts/stripe-setup.mjs` med live-nøkkelen og `--api https://staircalc.com`, deretter de to
   hemmelighetene. Kjøp gjort i testmodus teller ikke lenger da.
5. Adressen for slettehendelser hos Trygwe byttes til domenet (adminpanelet, /admin/klienter).
