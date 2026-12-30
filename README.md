# smmhub

Panel SMM Fastline / Greywolf Group: plan miesiąca, teksty, mailingi i publikacja w jednym miejscu. https://smmhub.fastline.pl

## Jak to działa

1. Baza wiedzy (strategia, zasady, oferta ze strony) i święta trafiają do AI.
2. AI układa plan miesiąca i pisze każdą pozycję osobnym zadaniem w kolejce.
3. Człowiek poprawia, wybiera zdjęcie i akceptuje. Zmiana treści po akceptacji cofa akceptację.
4. Zaakceptowane posty na Facebook i Instagram wychodzą same. Mailingi eksportuje się do Pipedrive Campaigns.

## Uruchomienie

```
npm ci
npm run dev
npm test
npm run build
```

Wdrożenie strony: push na `main` (GitHub Actions, `.github/workflows/deploy.yml`).

Backend (Supabase `cpkepzkguxgoggmurwrx`), token tylko w zmiennej środowiska:

```
export SUPABASE_ACCESS_TOKEN=...
python3 scripts/sql.py supabase/migrations/NNNN_nazwa.sql
scripts/deploy-functions.sh
```

## Klucze

Klucze AI, Meta i Dysku wpisuje się w panelu: Ustawienia. Leżą zaszyfrowane w Supabase Vault, czytają je tylko funkcje serwerowe. W repozytorium jest wyłącznie klucz publiczny Supabase; dostęp do danych pilnuje RLS.

## Struktura

- `src/`: panel (React, Vite, Motion)
- `shared/`: parser maili, terminy, reguła bez długich myślników; kopiowane do funkcji przez `scripts/sync-shared.mjs`
- `supabase/functions/api`: akcje z panelu, `worker`: kolejka i publikacja co minutę
- `supabase/migrations`: baza, RLS, cron, Vault

Ikony: Solar (480 Design, CC BY 4.0) i Remix Icon.
