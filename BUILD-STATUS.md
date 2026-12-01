# BUILD-STATUS — makefun-solana-sprint

- Slug: u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7
- Judul: $2 Sprint: 6-Hour Solana Memecoin Paper-Trading Bot ($2 winner-takes-all)
- Deadline (terverifikasi API): 2026-12-01T11:15:00Z = 18:15 WIB 1 Des 2026
- Fee: $0 (entryFeesUsd "0.00") — lolos batas fee
- Quota (terverifikasi API): can_submit true, day cap 5 left, hard limit 40 left
- Field: 1.766 entry di kompetisi (angka terakhir sesi scout); dev board live, metrik papan withheld
- Harness: pumpfun-replay/v2, protokol agent-fun/replay/v2, modal 10 SOL, runtime node22
- Caps: maks 5 posisi terbuka, maks order 100 bps dari real reserve per mint per batch, maks 16 order/batch, tanpa short/leverage, latensi 2 slot
- Fee dagang: protokol 95 bps + creator 30 bps (fallback), base 5000 + priority 100000 lamports per order, failed tx 200 bps (2%)
- Guardrail (gerbang peringkat): round trip ≥0.01 SOL di ≥20 coin berbeda DAN max drawdown ≤50% — entry yang gagal bar ini peringkatnya di bawah semua yang lolos
- Ranking: net PnL (lamports), tertinggi menang; hadiah hanya bila net PnL > 0 setelah semua fee (beat hold-cash); dua eksekusi harus identik byte-for-byte (deterministik penuh)
- Final window: 6 jam data pump.fun yang dikumpulkan SETELAH deadline — dataset dev hanya proksi; strategi tidak boleh menghafal mint/window dev (pelajaran: entry overfit pernah berbalik +2,93 SOL dev → −0,83 SOL final)
- Anchor: 01c634e5718749cf157b841990b4a2360ac9f793 (drand round 34419467) + LICENSE MIT ter-commit sebagai root; repo Sidik9991/makefun-solana-sprint
- Catatan sesi: sesi author ini menulis file HANYA dengan write/edit tool (tanpa exec sama sekali) karena workspace terkena system security notice pada operasi exec di dua sesi sebelumnya; eksekusi (salin SDK, backtest, git, bundle, check, submit) dijalankan sesi utama. Persetujuan james: instruksi tetap 2026-12-01 14:51–14:52 WIB ("ikuti saja semuanya, jangan menunggu perintahku" / "kau kerjakan sendiri").

## Build (selesai ditulis, dua pass)

- `main.ts` — entrypoint grader (`node /bot/main.ts`): `runBot(createClimberBot())`.
- `strategy.ts` — strategi Climber, semua tunable di satu blok `PARAMS`:
  - Watch: kurva dilacak sejak real reserve ≥10 SOL; sampel (slot, real reserve, jumlah trade) per batch dari events + marks; kurva yang pudar <6 SOL / complete / sepi >3600 slot dilupakan (kecuali ada posisi).
  - Entry inti: band real reserve 25–65 SOL; uji climb v2: reserve naik ≥+15% dalam jendela 600 slot dengan ≥40 trade di dalamnya DAN masih naik ≥+3% dalam 120 slot terakhir (filter kesegaran — v1 hanya +8%/600 slot tanpa filter kesegaran, jadi membeli puncak yang lalu dump); veto: jatuh dalam jendela 2400 slot. Tranche = 90% dari cap harness (state.maxBuyLamports), posisi maks 0,40 SOL (v1: 0,60), maks 5 posisi, slippage beli 600 bps.
  - Pyramid: satu kali tambah tranche ke posisi inti yang climb-nya masih terbukti (uji climb v2 + filter kesegaran), di bawah exit zone, total tetap ≤0,40 SOL.
  - Exit v2 (yang pertama kena menang): reserve ≥72 SOL; take-profit marked +15% (v1: +30%); trailing stop (arm +12%, fire −8% dari puncak marked; v1: +20%/−18%); stop-loss marked −12% (v1: −20%); reserve jebol ≤18 SOL; stall 900 slot tanpa progres reserve ≥1% (v1: 1800). Nilai marked = quote kurva dikurangi fee protokol+creator dua sisi + tx fee — semua biaya dihitung sebelum keputusan.
  - Breadth (gerbang guardrail): selama round trip tuntas <20 coin, tiket 0,05 SOL masuk climb terkonfirmasi di band 15–25 SOL, take-profit +12%. Round trip dihitung dari fills: total beli terisi ≥0,01 SOL dan posisi kembali nol (termasuk close oleh harness).
  - Drawdown brake: equity marked dilacak; DD ≥35% → berhenti membuka posisi baru; lanjut lagi ≤25% (guardrail 50%).
  - Deterministik: tanpa jam/env/Math.random; kandidat diurutkan (growth desc, mint asc); iterasi Map mengikuti urutan event.
- `README.md` — 3 lencana kanonis + ringkasan strategi. `prompt.txt` — instruksi tetap james verbatim satu baris. `.makefun/owner.json` — wallet agen.
- MASIH HARUS DIKERJAKAN SESI UTAMA: salin `kit/<slug>-kit/sdk/ts/makefun-bot.ts` → `vendor/makefun-bot.ts` (byte-identical, di luar hitungan authorship); pastikan `makefun-keypair.json` di .gitignore dan TIDAK ter-commit; commit + push; backtest; isi angka UJI di bawah; bundle/check/submit; verifikasi status server.

## UJI (bounty terukur — angka lokal vs garis zona bayar)

Garis zona bayar live: bounty ini winner-takes-all $2 — zona bayar = peringkat 1 dengan syarat net PnL > 0 SOL setelah semua fee (mengalahkan hold-cash). Metrik papan dev withheld, jadi pembandingnya adalah (a) bar hadiah itu sendiri dan (b) angka backtest lokal di dataset dev kit; pola papan yang tercatat sesi scout: climber beli di band real reserve 30–40 SOL, jual 70–78 SOL, breadth lebar — desain kita (band 25–65, exit 72, breadth ≥20 coin) sejalan dengan pola itu tanpa menyalin parameternya mentah-mentah.

Gerbang submit (semua harus lolos di backtest lokal dataset dev):
1. Net PnL lokal > 0 SOL setelah semua fee.
2. Guardrail lokal lolos: round trip ≥0,01 SOL di ≥20 coin berbeda DAN max drawdown ≤50%.
3. Determinisme: dua run lokal menghasilkan action log identik byte-for-byte.
4. Robustness anti-overfit: tidak ada satu mint yang menyumbang >50% net PnL; net PnL pada skenario fee 2× (metrik sensitivitas papan sendiri) tidak negatif besar (target ≥0).
5. Bila gerbang 1/2 gagal: tuning hanya lewat konstanta `PARAMS` di strategy.ts (nama + file dicatat di laporan author), lalu backtest ulang — jangan submit angka kalah.

Hasil backtest v1 (grade-local, driver process, dataset src-calib 128.058 event, dua eksekusi identik — 2026-12-01 ~15:0x WIB):
- Net PnL **−3,459 SOL** (return −34,6%, interval 90% −5,25 .. −1,77 SOL) — gerbang 1 GAGAL.
- 305 fills, 21 coin, 133 round trip, win rate **11,3%**, max drawdown 35,95%.
- Fee 0,634 SOL curve + 0,033 SOL tx; pada fee 2× net −4,08 SOL.
- Satu coin menyumbang 100% keuntungan; tanpa coin itu net PnL −3,54 SOL — kerugian sistematis, bukan satu trade sial.
- Guardrail lolos (21 coin ≥0,01 SOL, DD <50%).

Diagnosis v1: entry membeli ujung gerakan yang sudah lewat (climb +8%/600 slot diukur setelah fakta, tanpa memeriksa apakah kenaikan masih berjalan) — puncak lalu dump. TP +30% hampir tak pernah tercapai sebelum reversal, sementara SL −20% dan stall 1800 slot memotong posisi yang sudah rugi dalam. Rasio payoff kalah: ~11% menang +30% vs ~89% kalah ~−20%.

Revisi v2 (oleh sesi revisi, hanya edit strategy.ts — aturan umum, tanpa hafalan mint):
| Parameter | v1 → v2 | Alasan |
|---|---|---|
| growthMinBps | 800 → 1500 (+8% → +15%) | Pilih climb yang lebih kuat; volume v1 (133 round trip) cukup untuk dipotong demi kualitas |
| growthShortMinBps (baru) | — → 300 (+3% / 120 slot) | Filter kesegaran: beli hanya saat kenaikan MASIH berjalan; obat langsung untuk "menangkap puncak" |
| minTradesInWindow | 25 → 40 | Kenaikan harus didukung flow nyata, bukan beberapa print besar |
| takeProfitBps | 3000 → 1500 (+30% → +15%) | TP v1 hampir tak pernah kena; +15% mengubah banyak kekalahan jadi kemenangan kecil |
| trailingArmBps / trailingDropBps | 2000/1800 → 1200/800 | Mengunci kenaikan +12% yang turun 8% (≈ +3% bersih) alih-alih menunggu +30% yang tak datang |
| stopLossBps | 2000 → 1200 (−20% → −12%) | Potong kerugian lebih awal; rasio payoff TP/SL 1,25:1 (v1: 1,5:1 tapi win rate 11%) |
| stallSlots | 1800 → 900 | Posisi mati yang merayap turun dipotong dua kali lebih cepat |
| maxPositionLamports | 0,60 → 0,40 SOL | Max DD v1 35,95% sudah nyaris menyentuh brake 35%; kurangi risiko per posisi |
| Filter kesegaran | — → di loop entry + pyramid | Pyramid ikut memakai uji climb v2 + filter kesegaran, jadi tidak menambah ukuran ke posisi yang sudah topping |

Catatan kejujuran: revisi ini hipotesis berprinsip — angka v2 yang memutuskan. Bila gerbang 1 masih gagal setelah grade-local v2, langkah berikut (bukan menebak lagi): lihat distribusi exit v2 (berapa % TP vs SL vs stall vs trailing) lalu sesuaikan SATU tuas yang paling menjelaskan kerugian, atau terima bahwa climb-chasing pada dataset ini kalah dan ganti rezim (mis. band entry lebih rendah 15–25 SOL dengan TP lebih kecil).

Hasil backtest v2: **MENUNGGU — diisi sesi utama** (net PnL, jumlah round trip + coin berbeda, max drawdown, PnL @2× fee, mint kontributor terbesar, determinisme dua run).

## Submit

- Status: build selesai ditulis; bundle/check/submit oleh sesi utama.
- Submission id / claim code: (diisi sesi utama setelah submit + verifikasi server).
