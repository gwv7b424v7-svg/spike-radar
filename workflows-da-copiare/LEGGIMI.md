# Spike Radar – impennate di prezzo Magic su Cardmarket

Web app per iPhone (si installa dalla schermata Home) che:

- **ogni notte** analizza **tutte** le carte Magic singole di Cardmarket e ti avvisa quando il *prezzo minimo in vendita* sale oltre la soglia che scegli rispetto al giorno prima: in **percentuale**, in **euro**, con **entrambe** le condizioni oppure **per fascia di prezzo** (default: da 0,10 a 60 € avviso a +5 €, oltre 60 € avviso a +50%);
- controlla fino a **30 carte in watchlist ogni 4 ore** (6 volte al giorno), leggendo le inserzioni vere (solo inglese/italiano, da Near Mint in su), e avvisa se superano la stessa soglia rispetto al minimo delle ultime 24 ore;
- ha una **ricerca** stile Cardmarket (con filtri per espansione, rarità e prezzo), la **scheda della carta** (minimo, tendenza, medie vendite a 1/7/30 giorni, grafico) e la sezione **Espansioni** con l'andamento di ogni set;
- segnala anche i **ribassi**, ma solo se confermati (tendenza delle vendite in calo da 7 giorni, minimo basso per 2 giorni di fila, oppure in watchlist il 3° prezzo più basso sceso per 2 controlli consecutivi), così una singola copia svenduta non fa scattare l'avviso;
- per le carte in watchlist segnala quando le **copie disponibili crollano** (default: −40% in 24 ore, se prima erano almeno 10): spesso succede prima di un'impennata;
- controlla ogni giorno **ban, restrizioni e sban** in Standard, Pioneer, Modern, Legacy, Vintage, Pauper e Commander;
- ogni avviso mostra la **foto della stampa esatta** (set, numero, versione Borderless/Showcase/Etched…); tocca la foto per ingrandirla;
- al centro della Home mostra **le carte più vendute della settimana** su Cardmarket (classifica "Weekly Top Cards", letta ogni notte);
- la scheda di ogni carta ha un **grafico dell'andamento** (date sull'asse X, prezzo sull'asse Y; tocca un punto per i valori esatti);
- un **filtro anti-troll** scarta le inserzioni a prezzi assurdi, salvo conferma dalle vendite;
- il **mappamondo** apre la pagina Cardmarket della carta nel browser che scegli (Chrome, Safari, Edge, Firefox);
- manda **notifiche push** sull'iPhone e tiene lo storico degli avvisi, filtrabile per rialzi, ribassi e ban.

Gira tutto **gratis** su GitHub: GitHub Actions per le scansioni e GitHub Pages per l'app. Non servono server né abbonamenti.

---

## Per chi riceve l'app (nessuna conoscenza tecnica)
Basta aprire il link dell'app sul telefono. Alla prima apertura parte un **tutorial** e poi una **configurazione guidata** che spiega, con i link già pronti, come creare l'account GitHub gratuito, la propria copia e il token. Il resto (sito, chiavi delle notifiche, prima scansione) lo fa l'app da sola.

> **Per il proprietario:** perché gli altri possano creare la loro copia con un tocco, nel tuo repository vai su **Settings → General** e spunta **Template repository**.

## Installazione del proprietario (circa 20 minuti, meglio da computer)

### 1. Crea il repository
1. Crea un account su [github.com](https://github.com) se non ce l'hai.
2. In alto a destra tocca **+ → New repository**. Nome: `spike-radar`. Visibilità: **Public** (così Actions e Pages sono gratuiti). Spunta **Add a README file**. Poi **Create repository**.

### 2. Carica i file
1. Nel repository: **Add file → Upload files**.
2. Trascina **tutto il contenuto** della cartella `spike-radar` (le cartelle `app`, `data`, `scripts`, `workflows-da-copiare` e i file `config.json`, `package.json`, `.gitignore`, `LEGGIMI.md`), poi **Commit changes**.

### 3. Crea i 3 automatismi (workflow)
La cartella `.github` è nascosta sul computer e spesso non viene caricata. Creala così, una volta per ognuno dei 3 file in `workflows-da-copiare`:
1. **Add file → Create new file**.
2. Come nome scrivi `.github/workflows/daily.yml`. Lo slash crea le cartelle da solo.
3. Incolla il contenuto del file `workflows-da-copiare/daily.yml` e fai **Commit changes**.
4. Ripeti con `watchlist.yml` e `test-push.yml`.

### 4. Attiva l'app (GitHub Pages)
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Poi **Actions → "Scansione giornaliera e pubblicazione app" → Run workflow**. La prima scansione dura qualche minuto. Alla fine, l'indirizzo dell'app compare in Settings → Pages (tipo `https://tuonome.github.io/spike-radar/`).

### 5. Crea il token per l'app
1. GitHub → foto profilo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Durata: 1 anno. **Repository access: Only select repositories → spike-radar**.
3. **Permissions → Repository permissions**: **Contents: Read and write** e **Actions: Read and write**.
4. Genera il token e copialo.

### 6. Installa l'app sull'iPhone
1. Apri l'indirizzo dell'app in **Safari o Chrome** → **Condividi → Aggiungi alla schermata Home** (in Chrome il tasto Condividi è nella barra dell'indirizzo).
2. Apri **Spike Radar dall'icona** (non da Safari) → ⚙️ **Impostazioni**: inserisci utente, nome del repository e token → **Salva e verifica**.
3. Sempre in Impostazioni: **Genera chiavi notifiche**. Copia la chiave privata che appare e salvala su GitHub in **Settings → Secrets and variables → Actions → New repository secret**, con il nome `VAPID_PRIVATE_KEY`.
4. Vai su **Avvisi → Attiva notifiche** e consenti. Poi **Invia notifica di prova**.

Fatto. Le soglie si cambiano da Impostazioni nell'app.

### 6 bis. Installa l'app su Android
È la stessa app: un'unica installazione su GitHub serve più telefoni, iPhone e Android insieme, che condividono watchlist e avvisi.
1. Apri l'indirizzo dell'app con **Chrome**. In alto compare **Installa Spike Radar → Installa** (oppure dal menu ⋮ → **Installa app**).
2. Apri l'app dall'icona → ⚙️ **Impostazioni**: inserisci utente, repository e token (puoi usare lo stesso token o crearne un altro) → **Salva e verifica**.
3. Le chiavi delle notifiche sono già pronte se le hai create dall'iPhone. Vai su **Avvisi → Attiva notifiche**. Su Android la foto della carta compare dentro la notifica.

---

## Cose da sapere

- **Il catalogo completo si aggiorna una volta al giorno.** Cardmarket pubblica il file dei prezzi una volta al giorno, verso le 02:45. La scansione parte alle 03:35, con un secondo tentativo alle 07:10. Gli avvisi sul catalogo cominciano dal **secondo giorno**, perché serve un giorno precedente con cui confrontare.
- **"Prezzo minimo"** è l'inserzione più economica in qualsiasi lingua e condizione. La **tendenza** si basa sulle vendite, quindi segue in ritardo (è il caso dei 1,50 € → 15 €). La sezione *Sospette* in Home mostra le carte con il minimo ad almeno il doppio della tendenza.
- **Le singole vendite non sono pubbliche.** Cardmarket pubblica solo le medie a 1, 7 e 30 giorni, ed è quello che l'app mostra.
- **Watchlist:** le pagine vengono aperte una alla volta, con 6–14 secondi di pausa, per un totale di circa 180 pagine al giorno con 30 carte. Cardmarket non pubblica un limite ufficiale e i suoi termini non prevedono l'accesso automatico alle pagine. Se un controllo viene bloccato, l'app lo segnala ("bloccata") e riprova al giro successivo. Se succede spesso, riduci il numero di carte.
- **Storico:** l'app tiene 30 giorni per ogni carta e 120 giorni per le espansioni, a partire dal giorno dell'installazione.
- **Ricerca:** usa Scryfall (nomi in inglese). I prezzi in lista sono quelli che Scryfall riceve da Cardmarket. La scheda della carta mostra i dati del file ufficiale.
- **Foto nelle notifiche:** sull'iPhone le notifiche push delle web app mostrano solo il testo; la foto della carta la vedi aprendo l'avviso nell'app. Con l'app **ntfy** (vedi sotto) la foto compare anche dentro la notifica.
- **Più vendute della settimana:** la classifica si legge da una pagina di Cardmarket una volta al giorno. Se una notte la pagina non risponde, l'app tiene la classifica precedente e riprova la notte dopo.
- **Copie disponibili:** il file giornaliero di Cardmarket non contiene le quantità, quindi questo controllo vale solo per le carte in watchlist (si legge il numero "Available items" sulla pagina della carta).
- **Ban:** i dati arrivano da Scryfall, che di solito aggiorna l'elenco il giorno stesso dell'annuncio. Il primo giorno l'app salva l'elenco attuale; gli avvisi partono dal giorno dopo.
- **Alternativa alle notifiche push:** installa l'app **ntfy** sull'iPhone, iscriviti a un argomento con un nome difficile da indovinare e salvalo come segreto `NTFY_TOPIC` su GitHub.

## Cambiare i parametri
Tutto è in `config.json`, modificabile anche dall'app:

| Parametro | Default | Significato |
|---|---|---|
| `alerts.mode` | `bands` | `pct` = percentuale, `eur` = euro, `both` = entrambe, `bands` = per fascia di prezzo |
| `alerts.bands` | 0,10–60 €: +5 € · oltre 60 €: +50% | Fasce per prezzo di partenza: `min`, `max` (null = senza limite), `type` (`eur`/`pct`), `value`. Fuori dalle fasce: nessun avviso |
| `alerts.minPct` | 100 | Aumento minimo in % |
| `alerts.minEur` | 5 | Aumento minimo in € (modalità euro o entrambe) |
| `alerts.pctFloorEur` | 1 | In modalità percentuale: aumento minimo comunque richiesto in €, contro gli avvisi su carte da pochi centesimi |
| `troll.enabled` | true | Filtro anti-troll: ignora le inserzioni a prezzi assurdi |
| `troll.maxRatio` | 20 | Troll se il prezzo supera di N volte il riferimento (salvo vendite che lo confermano) |
| `troll.maxDiffEur` | 1000 | …oppure se la differenza supera questa cifra in € |
| `drops.enabled` | true | Avvisi di ribasso attivi |
| `drops.mode` / `drops.bands` | per fascia: 0,50–60 €: −5 € · oltre 60 €: −30% | Stesse opzioni dei rialzi, applicate ai cali |
| `stock.enabled` | true | Avviso sul calo delle copie disponibili (solo watchlist) |
| `stock.minDropPct` | 40 | Calo minimo delle copie in 24 ore, in % |
| `stock.minStart` | 10 | Considera solo carte che prima avevano almeno queste copie |
| `bans.enabled` / `bans.formats` | tutti | Controllo di ban e sban e formati da seguire |
| `daily.includeFoil` | true | Controlla anche le foil |
| `watchlist.maxCards` | 30 | Numero massimo di carte in watchlist |
| `watchlist.languages` | [1, 5] | Lingue: 1 inglese, 5 italiano, 3 tedesco, 2 francese, 4 spagnolo, 7 giapponese |
| `watchlist.minCondition` | 2 | 1 Mint, 2 Near Mint, 3 Excellent… |

La frequenza della watchlist è in `.github/workflows/watchlist.yml` (`17 */4 * * *` = ogni 4 ore).
