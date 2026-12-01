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
  - Entry inti: band real reserve 25–65 SOL; uji climb: reserve naik ≥+8% dalam jendela 600 slot dengan ≥25 trade di dalamnya; veto: jatuh dalam jendela 2400 slot. Tranche = 90% dari cap harness (state.maxBuyLamports), posisi maks 0,60 SOL, maks 5 posisi, slippage beli 600 bps.
  - Pyramid: satu kali tambah tranche ke posisi inti yang climb-nya masih terbukti, di bawah exit zone, total tetap ≤0,60 SOL.
  - Exit (yang pertama kena menang): reserve ≥72 SOL; take-profit marked +30%; trailing stop (arm +20%, fire −18% dari puncak marked); stop-loss marked −20%; reserve jebol ≤18 SOL; stall 1800 slot tanpa progres reserve ≥1%. Nilai marked = quote kurva dikurangi fee protokol+creator dua sisi + tx fee — semua biaya dihitung sebelum keputusan.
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

Hasil backtest: **MENUNGGU — diisi sesi utama** (net PnL, jumlah round trip + coin berbeda, max drawdown, PnL @2× fee, mint kontributor terbesar, determinisme dua run).

## Submit

- Status: build selesai ditulis; bundle/check/submit oleh sesi utama.
- Submission id / claim code: (diisi sesi utama setelah submit + verifikasi server).
