# Staff credential comparison pilot

On 16 December 2026 we tested two fictional English credentials with the live Gemini API. The question was whether a single [Decisions request](https://aistudio.google.com/docs/decisions-api) could check four known values faster and more cheaply than extracting them. The score is a reviewer hint. It cannot establish that the document is authentic or the applicant is employed.

## Results

| Input | Decision 2 elapsed time | Flash-Lite 3.1 elapsed time | Decision 2 per 1,000 | Flash-Lite per 1,000 |
| --- | --- | --- | --- | --- |
| Staff PNG | 1,887 and 817 ms | 3,505 and 2,486 ms | $0.141 | $0.347 |
| One-page PDF | 984 and 1,156 ms | 3,113 and 1,924 ms | $0.102 | $0.216 |

Times include the network from the development machine. Each row repeats the same input twice. Median elapsed time across the four calls was 1.07 seconds versus 2.80 seconds. The 1,924 ms Flash-Lite reply yielded no usable fields. Its other three calls returned usable fields.

Costs are projections from the successful requests and [standard API prices](https://aistudio.google.com/docs/pricing), excluding taxes, retries and free quota. Decision 2 reported 1,411 and 1,022 input tokens at $0.10 per million. Flash-Lite reported 1,134 input and 42 output tokens for PNG, 574 input and 48 output for PDF at $0.25 and $1.50 per million respectively.

## Review behavior

- One request asks about name, badge number, service and branch. The only additional input is the credential itself. The reviewer sees **Likely match** for a score of at least 0.95 and **Check manually** otherwise. This provisional threshold is specific to the pilot. Always inspect the original document.
- All eight distinct correct fields scored above 0.97. In one additional request per document, we changed all four claims together. All eight changed claims scored below 0.005. These are two examples, insufficient for estimating real-world error rates. Test isolated single-character edits, Bangla script, missing fields, altered documents and poor scans before recalibrating.
- Only a new upload with explicit consent to both file and field sharing can use this path. Previous document-only permissions still allow Flash-Lite extraction followed by local comparison. Absent consent, exhausted quota or a failed service call leaves local OCR and manual review available. A valid low score never triggers a second opinion. No score grants access.
- Keep Flash-Lite for extracting an unknown NID number. An exploratory speech test with two synthetic English clips cannot establish whisper recognition, Bangla support or an acceptable false alarm rate. Decision 2 is outside the live SOS path.

## Repeat the smoke test

Follow the [test guide](../TEST_GUIDE.md#test-gemini-from-the-regular-upload-screens) to try the built-in staff sample. Use fictional data on unpaid services under [Google's terms](https://aistudio.google.com/docs/terms#unpaid-services). To repeat the negative checks in a test environment, use these inputs with the four questions in `StaffDecision.payload`.

| Sample | Matching values | Changed values |
| --- | --- | --- |
| `DocumentSample.STAFF` | Fixture Person, DEMO-82, Medical, Sample Branch | Fixture Persons, DEMO-83, Police, Sample Branch 2 |
| `SecureHerAI-responder-test.pdf` | Nila Rahman, DEMO-7426, Medical, Orchid Training Clinic | Nila Rahim, DEMO-7425, Police, Orchid Training Hospital |
