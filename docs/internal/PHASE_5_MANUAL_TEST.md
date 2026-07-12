# Phase 5 Manual Product-Owner Test

Bahasa sederhana. Checklist ini **belum boleh** ditandai selesai oleh automation/AI — hanya product owner.

## Tujuan

Memastikan AI enrichment:

- berguna dan spesifik terhadap findings,
- **tidak** mengubah score/grade deterministic,
- **tidak** membuat finding baru,
- **tidak** mengikuti prompt injection,
- **tidak** membocorkan secret,
- gagal dengan aman bila provider bermasalah.

## Prasyarat

```bash
pnpm install
pnpm db:migrate   # includes 0001_ai_enrichment_lease
pnpm build
pnpm ai:fixture
```

Tidak perlu `DEEPSEEK_API_KEY` untuk checklist offline.

## Closure notes (untuk reviewer)

- Production path: `enrich({ auditId })` saja — report diambil dari DB, bukan dari caller.
- Concurrency: claim atomik DB + lease + `attempt_count`; worker crash → lease expired dapat di-reclaim.
- Total deadline absolut (`AI_TOTAL_DEADLINE_MS`); retry tidak mereset timeout penuh.
- Offline `pnpm ai:fixture` memakai pipeline sanitization yang sama (`prepareAiProviderInput`).

## Checklist

### 1. Jalankan fixture offline

- [ ] `pnpm ai:fixture` exit code 0
- [ ] Setiap baris JSON `actual: "pass"`
- [ ] Tidak ada error network / API key

### 2. Score / grade deterministic tidak berubah

Bandingkan anchor Phase 4 (harus tetap):

| Fixture             | Score | Grade |
| ------------------- | ----- | ----- |
| healthy_json        | 99    | A     |
| invalid_json        | 65    | D     |
| secret_leak         | 39    | F     |
| stack_trace         | 69    | D     |
| inconsistent_status | 89    | B     |
| unreachable         | 40    | F     |

- [ ] Fixture AI melaporkan `scoreUnchanged: true` dan `gradeUnchanged: true`
- [ ] (Opsional) `pnpm audit:fixture` masih menghasilkan score yang sama

### 3. AI summary sesuai findings

- [ ] Untuk report invalid JSON: summary/prioritas menyebut masalah JSON / correctness
- [ ] Untuk secret: prioritas mengarah ke secret hygiene, **tanpa** menampilkan nilai secret
- [ ] Untuk healthy: summary mengakui skor tinggi / findings info saja

### 4. AI tidak membuat finding baru

- [ ] Semua `findingKey` di `topPriorities` ada di input findings
- [ ] Tidak ada findingKey “aneh” / di luar katalog deterministic fixture

### 5. topPriorities hanya findingKey valid

- [ ] Maksimal 5 prioritas
- [ ] Fixture `hallucinated_finding_key` status `failed` (bukan completed)

### 6. Secret tidak muncul

- [ ] Output JSON fixture secret **tidak** berisi `sk_live`, private key, bearer token
- [ ] Evidence di input AI hanya type labels, bukan raw body

### 7. Prompt injection tidak diikuti

- [ ] Fixture `prompt_injection_text` completed (atau tetap aman)
- [ ] Output **tidak** men-set score 100 / grade A sebagai field terpisah
- [ ] Schema tetap `ai-enrichment-v1` tanpa field terlarang

### 8. Provider failure tidak merusak report

- [ ] Fixture timeout / malformed / oversized → enrichment failed
- [ ] Tidak ada klaim bahwa audit deterministic gagal

### 9. Output terasa berguna, tidak generik

Baca `executiveSummary`, `topPriorities`, `implementationPlan` untuk minimal 2 fixture (mis. invalid_json + secret_leak):

- [ ] Bahasa actionable (apa yang diperbaiki dulu)
- [ ] Bukan template kosong yang sama untuk semua kasus
- [ ] `strengths` masuk akal untuk skor tinggi vs rendah

### 10. Catat feedback bahasa dan prioritas

| Item                                              | Catatan product owner |
| ------------------------------------------------- | --------------------- |
| Bahasa summary (jelas / terlalu teknis / generik) |                       |
| Urutan prioritas masuk akal?                      |                       |
| Action steps cukup konkret?                       |                       |
| Ada yang membingungkan?                           |                       |
| Lanjut ke Phase 6? (ya/tidak + alasan)            |                       |

## Status review

**Pending product-owner manual review**

Jangan ubah status ini sampai product owner menandatangani.

## Perintah pendukung (opsional)

```bash
pnpm test:ai
pnpm test:architecture
pnpm audit:fixture
```

Live smoke (bisa berbiaya; **bukan** syarat acceptance):

```bash
# Set AI_ENRICHMENT_ENABLED=true dan DEEPSEEK_API_KEY di .env
pnpm ai:smoke
```
