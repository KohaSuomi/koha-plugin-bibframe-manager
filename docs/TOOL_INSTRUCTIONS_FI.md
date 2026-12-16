# Bibframe Manager — Käyttöohjeet (suomeksi)

Käyttöohjeet **Bibframe Manager** -liitännäisen työkalusivulle Kohassa
(Työkalut → Liitännäiset → Bibframe Manager).

English version: [TOOL_INSTRUCTIONS_EN.md](TOOL_INSTRUCTIONS_EN.md)

---

## Yleiskuvaus

### Oikeudet

- Työkalusivun avaaminen vaatii Kohan **Liitännäiset → Työkalu** -oikeuden
  (`plugins: tool`). Superlibrarian-oikeus sisältää sen automaattisesti.
- **Record builder**- ja **Work match candidates** -välilehdet vaativat
  lisäksi kuvailuoikeuden (`editcatalogue` tai superlibrarian). Ilman sitä
  käyttäjä näkee vain **Search index** -välilehden.

Bibframe Manager -työkalussa on kolme välilehteä:

| Välilehti | Kenelle näkyy | Tarkoitus |
|-----------|---------------|-----------|
| **Search index** | Kaikille | Hakee semanttisesta varastosta rakennetusta Elasticsearch-indeksistä. |
| **Record builder** | Käyttäjät, joilla on `editcatalogue`-oikeus tai superlibrarian | BIBFRAME / BFFI -tietueiden rakentaminen ja muokkaus sekä vienti. |
| **Work match candidates** | Käyttäjät, joilla on `editcatalogue`-oikeus tai superlibrarian | Work clustering -moottorin ehdottamien parien tarkistus. |

## Search index (Hakutulokset)

Hakee semanttisesta varastosta (Work / Instance / Item) rakennetusta
Elasticsearch-indeksistä.

- **Haku**: kirjoita hakusana ja paina <kbd>Enter</kbd> tai paina *Search*.
  Käytä `*`-jokeria, esim. `cya*` (kenttä tukee myös CCL-tyylisiä hakuja).
- **Suodattimet**: avaa `+`-painike hakukentän vierestä.
  - **Field**: kaikki kentät, otsikko (Title), tekijä (Author/Agent),
    aihe (Subject), julkaisija (Publisher) tai osateos (Component part).
  - **From date / To date**: rajaa julkaisupäivämäärän mukaan.
  - **Sort**: osumatarkkuus, uusin ensin, vanhin ensin tai otsikko A-Ö.
  - **Fasetit**: formaatti (Format), teostyyppi (Work type) ja kieli
    (Language) tulosmäärineen (näytetään ensimmäisen haun jälkeen).
  - *Apply* tekee haun valituilla suodattimilla; *Clear* nollaa ne.
    Aktiivisten suodattimien määrä näkyy `+`-painikkeen merkissä.
- **Tulokset** näyttävät teoksen nimen (linkki Kohan tietuesivulle),
  tekijät rooleineen, julkaisijan / päivämäärän / formaatin, aiheet,
  osateokset (isäntälinkki ja ISSN) sekä niteiden saatavuuden. Niderivit
  linkittävät Kohan nidetietoihin ja näyttävät tilan (saatavilla, lainassa,
  varattu, kadonnut, poistettu jne.).
- **Toiminnot** tuloksittain:
  - *Edit in builder* (vaatii kuvailuoikeuden) lataa tietueen Record
    builder -välilehdelle.
  - *View details* avaa erillisen Record detail -sivun: tallennettu
    yhteenveto (teos, alkuperäinen nimeke, kieli, teostyyppi, aiheet,
    tekijät, instanssit, tunnisteet), osateokset ja kaikki linkitetyt
    tripletit. Sivulla on myös LoC/WEMI-muodon valitsin ja *Edit in
    builder* -painike (kuvailuoikeuden vaatien).
- **Näppäimet**: <kbd>↑</kbd> / <kbd>↓</kbd> liikkuvat tuloksissa,
  <kbd>Enter</kbd> avaa valitun tietueen Record detail -sivun.
- **Sivutus**: vierittäminen lähelle loppua lataa lisää tuloksia
  automaattisesti; myös *Load more* -painike on käytettävissä.
- **Hakuhistoria**: viimeisimmät haut tallennetaan selaimen paikalliseen
  muistiin (enintään 20) ja ehdotetaan kirjoitettaessa. <kbd>↑</kbd> /
  <kbd>↓</kbd> valitsee ehdotuksen, <kbd>Enter</kbd> suorittaa haun ja
  <kbd>Esc</kbd> sulkee listan.

## Record detail (Tietueen tiedot)

Erillinen, vain luku -muotoinen näkymä tallennetusta BIBFRAME-tietueesta.
Saatavilla hakutuloksista (*View details*) tai `?detail=N`-URL-parametrilla
(käytetään myös Kohan hakutulosten kautta). Käytettävissä kaikille
`plugins: tool` -oikeuden omaaville.

- **Sisältö**: teos (nimeke, alkuperäinen nimeke, kieli, teostyyppi,
  aiheet, URI), tekijät, instanssit (julkaisija, paikka, päivämäärä,
  laajuus, tunnisteet), osateokset ja kaikki linkitetyt tripletit.
- **Muotovalitsin**: vaihda tripletit WEMI (4-tasoinen) ja LoC BIBFRAME
  (3-tasoinen) -muotojen välillä; oletus on asetuksissa valittu standardi.
- **Toiminnot**: *Edit in builder* (vaatii kuvailuoikeuden) lataa
  tietueen Record builder -välilehdelle; *Back* palaa hakutuloksiin.

## Record builder (Tietueen rakentaja)

Rakenna Bibframe-tietue tyhjästä tai muokkaa hakutuloksista ladattua tietuetta
ja vie se Turtle-, JSON-LD-, N-Triples- tai RDF/XML-muodossa.

- **Asetukset**:
  - **Standard**: *BFFI* (Work > Expression > Manifestation > Item) tai
    *BIBFRAME 2.0* (Work > Instance > Item). Standardin vaihtaminen lataa
    muunnetun tietueen uudelleen niin, että entiteettiporras vastaa valintaa.
  - **Record ID**: tunniste, jota käytetään luoduissa URIissa. Numeerinen
    arvo tulkitaan Kohan biblionumeroksi ja mahdollistaa tietokantaan
    tallentamisen.
  - **Base URI**: URIen perusosa (oletus
    `http://urn.fi/URN:NBN:fi:bib:`).
  - **Output Format**: Turtle (`.ttl`), JSON-LD (`.jsonld`), N-Triples
    (`.nt`) tai RDF/XML (`.rdf`).
- **Tietueen rakentaminen**:
  - Lisää juurentiteetti klikkaamalla **Work**.
  - Lisää seuraava taso isäntäkortin *Add Expression* / *Add Instance*- tai
    *Add Manifestation* -painikkeesta. Niteet hallitaan Kohan `items`-taulussa,
    eikä niitä muokata tässä.
  - Jokaisessa entiteettikortissa on valinnainen **Entity URI**; jätä tyhjäksi,
    niin URI luodaan automaattisesti Record ID:n ja entiteettityypin pohjalta.
  - **Properties**: valitse ehdotettu predikaatti valikosta tai *Custom
    Property...* ja kirjoita predikaatti-URI. Syötä arvo ja valitse objektin
    tyyppi **Literal** tai **URI**.
  - **Relationships**: valitse ehdotettu suhde tai *Custom...* ja syötä
    kohde-URI.
  - Kortin voi kutistaa nuolipainikkeesta; entiteetin poistetaan
    *Remove*-painikkeella.
- **Toiminnot**:
  - *Generate Bibframe* tuottaa tripletit ja muotoillun tulosteen.
  - *Reset Form* tyhjentää kaikki entiteetit ja tulosteen vahvistuksen
    jälkeen.
- **Generated output**:
  - *Copy to Clipboard* kopioi tulosteen.
  - *Download* tallentaa tulosteen tiedostona.
  - *Save to Database* näytetään vain numeerisella Record ID:llä
    (biblionumero).
- **Olemassa olevan tietueen muokkaus**: käytä hakutuloksen *Edit in
  builder* -painiketta; muunnettu tietue ladataan muokattavaksi
  entiteettiportaaseen.

## Work match candidates

Tarkastele work clustering -moottorin muodostamia pareja: automaattisesti
hyväksyttyjä ja ihmisen tarkistusta odottavia.

- **Sarakkeet**: valintaruutu, ID, Tier, Relationship, Status, Reviewer,
  Work A, Work B, Evidence, Actions.
- **Taulukon tulkinta** (sama ohje sivun *How to read this table*
  -osiossa):
  - **Tier** on sääntö, joka loi parin. Tierit 1–6 hyväksytään
    automaattisesti; 7, 8, 11, 12 ja 13 vaativat ihmisen tarkistuksen;
    9 ja 10 ovat ehdottomia esteitä, eivätkä ne koskaan päädy jonoon.
    - **1** — yhteinen tunniste + sama tekijä
    - **2** — sama yhdenmukaistettu nimeke + sama tekijä
    - **3 / 4** — identtinen / lähes identtinen nimeke, sama kieli
    - **6** — käännöslinkki (`isTranslation` + alkuperäinen kieli)
    - **7** — kielten välinen, tekijän tai nimekkeen osuma (tarkistus)
    - **8** — puuttuva tekijä tai nimekkeen sisältyminen (tarkistus)
    - **11** — nimeke/tekijä täsmää, mutta päivämääräristiriita (tarkistus)
    - **12** — tekijän identiteettiä ei vahvistettu (tarkistus)
    - **13** — vapaa käännös (linkitetään, ei yhdistetä)
  - **Status**: `pending` = odottaa tarkistusta; `accepted` = yhdistetty tai
    linkitetty; `rejected` / `skipped` = jätetty erilleen; `reverted` =
    yhdistäminen peruttu.
- **Suodatus**: valitse status valikosta ja hae nimellä tai ID:llä.
- **Rivitoiminnot** (odottaville riveille): *Accept*, *Reject*, *Skip*.
  Hyväksytyn rivin yhdistämisen voi *Revert*oida.
- **Erätoiminnot**: valitse rivit (tai *select all*) ja käytä erän
  *Accept*, *Reject* tai *Skip* -painikkeita.
- **Evidence**: *Show* avaa modaalin, jossa on parin vastaavuussignaalien
  JSON-evidence.
- **Work A / Work B**: nimet linkittävät Kohan tietuesivulle kyseisen
  biblionumeron mukaisesti, kun linkki on saatavilla.
