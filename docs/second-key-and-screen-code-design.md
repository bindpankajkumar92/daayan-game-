# Doosri Chaabi aur Screen Code — Creative Design Notes

> **Sirf writing. Koi implementation nahi.**
> Ye file sirf soch, kahani aur proposed text ke liye hai. Maine koi game code, clue,
> string ya placement change nahi kiya. Neeche jo bhi note/text likha hai, wo future ke
> liye a proposal hai — agar MAN ho to tab kabhi `Clues.ts` / `Strings.ts` / `HouseScene.ts`
> mein utaarna.

---

## 0. Pehle ground — jo pehle se hai

Design isliye naya nahi lagna chahiye kyunki ye purani cheezon se nikalta hai. Jo maine
project mein dekha:

| Cheez | Abhi kya hai |
|---|---|
| Teen padlock | `GATE_KEYS = ['key-father', 'key-second', 'key-coffin']`. Gate keys **kisi bhi order** mein chalte hain (rule §7). |
| Father's Key | Diary ke saath, hidden room wardrobe. ✔ |
| Coffin Key | Taboot ke paas, son ki haddiyon ke saath. ✔ |
| **Second Key** | **Koi design nahi.** `SECOND_KEY_PENDING = true` — middle lock abhi "Force the middle lock" se khulta hai. `KEY_NAME['key-second'] = 'Second Key'` (sirf placeholder naam). |
| **Iron key prop** | `key-iron.glb` **pehle se attic store mein place hai** (`x 16.5, UP_Y+0.85, z -4.2`, id `key-iron`) — par kisi interaction se juda nahi. Matlab: key ka model maujood hai, bas uski kahani nahi. |
| Digital code | `SCREEN_CODE = '2709'` — lekin diary ke text mein 2709 kahin nahi likha. Code apne aap mein ek magic number hai. Ye game ke apne hard rule §9 ("player answer **derive** kare, guess nahi") ko todta hai. |
| Keypad | 4 slots, auto-submit, wrong code par clear — koi lockout/attempt counter nahi (fairness rule). |
| Camera / painting props | `painting-sus.glb` attic store ki west wall par pehle se hai; `cabinet-animated.glb` child's room mein (door + drawer). |
| Stale cheezein (sirf jaankari ke liye) | `KeypadOverlay.ts` ka comment abhi bhi purane **11:40 / clock** wale puzzle ki baat karta hai (clock hata diya gaya tha). `Strings.ts` mein red-key / clock / strongbox / breaker ki purani Hinglish entries hain. Inhe chhune ki zarurat nahi — bas itna jaan lo ki doc un purane designs ko repeat nahi karta. |

**Dono tasks ka ek hi matlab:** 2709 ko *derivable* banana, aur doosri chaabi ko *meaningful* banana —
aur dono ko aisi jagah se jodna jo player pehle se dekh chuka hai. Random naya prop nahi,
purane props ko nayi kahani.

---

## 1. Task 1 — Doosri Chaabi ("Maa ki Chaabi")

### 1.1 Ye kaun si key hai?

Middle lock ki chaabi **mother ki chaabi** hai.

Isse teen keys ka matlab clear ho jata hai — aur koi random "third key" nahi lagta:

| Lock | Chaabi | Kis ki yaadgar |
|---|---|---|
| Upar wala | Father's Key | Baap — sach (diary) |
| **Beech wala** | **Mother's Key** | **Maa — jise ghar se mita diya gaya** |
| Nichle wala | Coffin Key | Stepmother ka mara hua beta — ritual |

Stepmother apne bete ko taboot mein rakh ke uski yaadgar bana ke rakhti hai. Baap apni
yaadgar diary mein rakhta hai. Maa ke paas koi yaadgar nahi — uski *ek hi* photo drawer mein
band hai, uski haddiyan chhupi hui hain, aur hall wali family photo se uski jagah... (asli
mein baap ka chehra) khurach diya gaya hai. **Middle chaabi wahi chhupi hui yaadgar hai.**

### 1.2 Kahan (Where)

**Upper store / Attic Store** — `painting-sus.glb` ke **peeche**, jo wall ki taraf muh kiye
hung hai. Isi ke peeche `key-iron.glb` pehle se place hai. Koi naya model nahi chahiye.

Kyun yahan:
- Father ke chhupane ke tareeke yahi hain — hidden room bhi "woh darwaza jo woh aurat nahi
  khol sakti thi" ke peeche tha. Attic store usi upper wing mein hai, hidden door ke bilkul paas.
- Ye jagah player step 3–4 mein already explore karta hai (coords wala hidden door yahin hai).
  Nayi jagah dhoondhne ki zarurat nahi.
- "Picture turned to the wall" ek visual clue hai — player ko pehchaan hai: "ghar ki akhi
  cheez jo ulti taraf muh kiye hai."

### 1.3 Kab (When)

- **Prompts tabhi dikhte hain jab diary padhi ho** (step 5). Tab tak painting sirf ek painting
  hai. Diary ke baad us par "Look behind the painting" aata hai.
- Chaabi **kisi bhi order mein** uthaayi ja sakti hai (gate rule §7 safe hai) — par uski
  *khoj* story se gate hoti hai. Suggested flow: step 5 ke baad, step 9 (gate) se pehle.
- Gate par placeholder "Force the middle lock" ki jagah "Turn your mother's key" aata hai;
  `SECOND_KEY_PENDING` ka matlab khatam.

### 1.4 Kaise — player ko thoda dimag kahan lagana hai

Chain ek "aha" ke around bani hai: **"woh tasveer jo deewar ki taraf hai."**

1. Diary (step 5) mein nayi line: chaabi "us picture ke peeche hai jo usne deewar ki taraf
   ghoom di thi." Room ka naam nahi — sirf pehchaan.
2. Player pehle **galat jagah** me ja sakta hai — ye limitation hai, bug nahi:
   - Hall aur living ki saari photos bahar ki taraf muh kiye hain (mantel wali four frames,
     hall wali six-logon wali). Inme se koi "ulti" nahi.
   - Child's room ka `cabinet-animated.glb` drawer wala cabinet ek bohat convincing decoy hai
     — "chaabi drawer mein" wala purana pattern (wake room cabinet se seekha hua). Diary line
     "picture ke **peeche**" ushe reject karti hai.
3. Sahi jawab: upper store mein wo `painting-sus.glb` jo andar ki taraf/turn ho ke lata hai.
   Uske peeche nail par iron key.
4. Chhota twist jo scene ko yaadgaar banata hai: key ke saath ek chhota kard/label ho —
   us par sirf **"Maa"** likha ho. Player ko turant pata chal jata hai ye koi aam key nahi.

**Why it's not guessing:** diary exact visual deta hai ("the only thing facing the wrong
way"), aur house mein aisi cheez sirf ek hai. Player ko search karna hai, andaza nahi.

### 1.5 Proposed text (English game voice + Hinglish)

**Diary (`hidden.book` lines mein add — sirf proposal):**

> 'The middle key was your mother's. She could not bear to look at it, so I put it behind the one picture she turned to the wall. You will know it: it is the only thing in this house facing the wrong way.'

`Hinglish: 'Beech wali chaabi tumhari maa ki thi. Woh use dekhna bhi nahi chahti thi, isliye maine use us tasveer ke peeche rakha jo usne deewar ki taraf ghoom di thi. Pehchaan lena: ghar ki akhi cheez jo ulti taraf muh kiye hai.'`

**Painting interaction toast:**

> 'The painting swings out. A key hangs on the nail behind it. A small card says: Maa.'

`Hinglish: 'Tasveer bahar ghoomti hai. Peeche keel par ek chaabi latak rahi hai. Chhote kard par likha hai: Maa.'`

**On pickup / gate prompt:**

> 'Your mother's key.'  ·  'Turn your mother's key'

`Hinglish: 'Tumhari maa ki chaabi.'  ·  'Tumhari maa ki chaabi ghumao'`

**HUD key name:** `'key-second'` → `'Mother's Key'` (`Hinglish: 'Maa ki chaabi'`).

### 1.6 Alternatives (aur kya socha, kyun chhoda)

| Option | Kyun nahi |
|---|---|
| Child's room ke animated cabinet mein | Bohat obvious; wake-room cabinet ka pattern dobara. Decoy ke liye perfect, answer ke liye nahi. |
| Coffin mein, teesri key ke saath | Do keys ek jagah = three-room structure toot jata hai; teen locks ka matlab khatam. |
| Seethi par gira hua (tally marks ke paas) | Aise mil jata hai — "dimag lagana" hi nahi hota; aur father ne chhupaaya tha, giraya nahi. |
| Hall wali khurach-hui photo ke peeche | Chehra khurach gaya hai, chhupane ki jagah nahi; aur ye pehle area hai, bahut jaldi. |

---

## 2. Task 2 — Screen Code ("2709 kaise niklega")

### 2.1 Code badalna nahi — use samajhna hai

`2709` **canon hai**, aur is doc mein main ise nahi badalta. Problem ye hai ki aaj ye
sirf ek number hai. Isko **date** banate hain: **27 / 9 = 27 September**. Ye poori kahani
ke center mein baithta hai:

> **27 September = wo raat jab stepmother ka beta mara, mother ne ritual dekha, bhagti
> gayi,aur seedhiyon par pakdi gayi.** Ek hi date: beta ki maut, maa ki maut, aur har saal
> woh raat jiski taraf woh count karti hai (basement wale tally marks isi "count" ka
> atmosphere hain). Keypad isi raat ko maangta hai.

### 2.2 Kahan (jahan se answer milta hai)

**Do jagahon se — dono player pehle se dekh chuka hai:**

1. **Maa ki photo** (`photo-mother.glb`, wake room cabinet — step 1). Iske back par father
   ka chhota sa second hand: `27 · 9 — the night she was taken.`
2. **Diary** (`hidden.book` — step 5): "screen chaar ank maangta hai... 27 September."

Teeosri cheez format ke liye: keypad ke paas ek chhoti **scrap** — `FOUR FIGURES. THE DAY,
THEN THE MONTH.` Isse guess khatam, deduction bachta hai.

### 2.3 Kab (When)

- Photo step 1 mein mil jati hai (code ka *data* early mil jata hai — achha design: player
  baad mein "oh, ye to pehle padh chuka tha" ka feel paata hai).
- Diary step 5 mein code ka *matlab* deti hai.
- Actual use step 6 (basement keypad). Tension peak par, dark room mein.

### 2.4 Kaise — dimag wala step

Teen chhote steps, ek bhi guess nahi:

1. **Date ko four digits mein likhna:** `27 · 9` + `DAY, THEN MONTH` → `2709`. Ye wahi
   puzzle-grammar hai jo pehle clock/1140 ke saath thi — bas ab date aur zyada story-wali hai.
2. **Galat raaste band karna (decoy):** photo wall mein **11 columns + khaali 12th** hai.
   Ek player 1112 ya 1211 try kar sakta hai. Diary ki line isse pehle hi todti hai:
   *"Not the number of her photographs — the night."* Ye decoy dhokha dene ke liye hai, aur
   saath hi "twelfth is you" wale ending image ko reinforce karta hai.
3. **Tally marks ka echo:** `10 groups of five + 1 fresh` — "kisi ne din ginayi." Code
   ka matlab *date* hai, count nahi. Player jis ne tally dekha hoga, use "she counts" ka
   reference turant samajh aayega.

**Why it's not guessing:** date do alag rooms mein milta hai (photo + diary), format teesri
jagah (keypad scrap), aur galat jawab diary se khud reject. §9 safe.

### 2.5 Proposed text (English + Hinglish)

**Maa ki photo — back par naya line (existing line ke saath, replace nahi):**

> 'At the edge, in a second hand, pressed small: 27 · 9 — the night she was taken.'

`Hinglish: 'Kone par, doosre haath se, chhota sa: 27 · 9 — woh raat jab use le gaye.'`

**Diary mein naya line (code ke liye):**

> 'The screen asks for four figures. It wants the night it all began: the twenty-seventh of September. Her boy died that night; your mother saw what she did and tried to run. That is the date she counts back to, every year. Not the number of her photographs — the night.'

`Hinglish: 'Screen chaar ank maangta hai. Woh raat chahiye jab sab shuru hua: sattaees September. Uska beta usi raat mara; tumhari maa ne dekha aur bhagne ki koshish ki. Woh isi date par har saal wapas aati hai. Uski photos ki ginti nahi — woh raat.'`

**Keypad ke paas chhoti scrap:**

> 'FOUR FIGURES. THE DAY, THEN THE MONTH.'

`Hinglish: 'CHAAR ANK. PEHLE DIN, PHIR MAHINA.'`

**Code solve hone par toast (existing line + Hinglish):**

> 'The lock clicks. The screen can slide now.'

`Hinglish: 'Lock khul gaya. Ab screen sarka sakte ho.'`

### 2.6 Alternatives (socha, chhoda)

| Option | Kyun nahi |
|---|---|
| 2709 ko arbitrary number rakho | §9 toot jata hai — player guess karega, derive nahi. |
| Code = 11 / 12 photo-wall count | Ye decoy hai; aur bahut easy. |
| Code = tally 51 → 0051 / 5100 | 51 ka day/month se koi matlab nahi; random lagta hai. |
| 1140 / clock wala purana puzzle | Clock game se hata diya gaya; stale comment sirf leftover hai. |

---

## 3. Interconnection map — kyun ye dono "random" nahi

```
              ┌─────────────────────────────────────────────┐
              │  MAA KI PHOTO  (wake cabinet · step 1)       │
              │  front: "My son, my whole world — Maa"       │
              │  back:  27 · 9  +  "the night she was taken" │
              └───────┬─────────────────────────┬───────────┘
                      │ date                     │ "usne mita diya"
                      ▼                          ▼
        ┌─────────────────────────┐   ┌──────────────────────────────┐
        │ SCREEN CODE = 2709      │   │ MIDDLE KEY = maa ki chaabi   │
        │ + diary: "27 September" │   │ + diary: "picture ulti taraf"│
        │ + keypad scrap: format  │   │ + attic store painting-sus   │
        │ - decoy: 11 + empty 12  │   │ - decoy: animated cabinet    │
        └────────┬────────────────┘   └──────────────┬───────────────┘
                 │                                   │
                 ▼                                   ▼
        paper screen slide                "Turn your mother's key"
        → coffin → Coffin Key             → middle bolt khulta hai
                 │                                   │
                 └────────────┬──────────────────────┘
                              ▼
                   TEEN LOCKS → gate → ending
                   ("The twelfth nail is still empty.")
```

Jo purane clues dobara kaam mein aate hain (kuch bhi naya banane ke bajaye):

- **Maa ki photo** → dono puzzles ka shared hub.
- **Diary** → sach + code ka matlab + chaabi ki jagah; "one document across three rooms"
  wala Clues.ts wala principle preserved.
- **Photo wall (11 + khaali 12)** → code ke liye decoy, ending ke liye image.
- **Basement tally** → "she counts" ka atmospheric proof; 2709 ki *date* seamatlab rakhti hai.
- **Hall/living photos** → "middle chaabi wahan nahi" ka proof (sab seedhe muh) + stepmother
  jo nahi booti (mantel wali four frames).
- **key-iron.glb / painting-sus.glb / cabinet-animated.glb** → pehle se maujood props; sirf
  unhe kahani di gayi.

---

## 4. Chhota reality-check (implementation ke liye, abhi nahi)

Agar kabhi MAN ho aur ye utaarna ho, to ye jagahon par hongi — **abhi maine inme se kuch
nahi chhua**:

- `Clues.ts` — `hidden.book` mein 2 lines; `bedroom.mother-photo` mein 1 line; naye clue ids
  (`basement.code-scrap`, `attic.painting`) sirf tab agar physical note chahiye.
- `Strings.ts` — upar wali Hinglish entries.
- `HouseScene.ts` — `SECOND_KEY_PENDING = false`; middle lock label/pickup; keypad scrap aur
  painting ke `interact.add` hooks; `KEY_NAME['key-second'] = 'Mother's Key'`.
- `ModelProps.ts` — existing `key-iron` placement ko painting ke peeche align karna (abhi
  open wall par hai; openly dikhai deni chahiye nahi).
- `KeypadOverlay.ts` ka stale 11:40 comment — update ya hata dena (sirf comment).

Baaki sab kuch pehle se hai. Creative kaam yahi tha: **number ko date banana, aur key ko maa
ki yaadgar banana** — taake player ko lage ki ghar ne ye raaz pehle se uske liye chhupa rakhe
the, na ki kisi ne naye puzzle chipka diye.
