# Bangladesh historical district summaries

## Dataset and attribution

The source is MD Selim Reza, Rakib Mia, Abid Khan and Tapon Paul (2025), [Rape Case in Bangladesh (2020-2024), Mendeley Data, V1](https://doi.org/10.17632/7pmk97ffcs.1), published 27 November 2025. The [Creative Commons Attribution 4.0 license](https://creativecommons.org/licenses/by/4.0/) applies to the dataset. Retain this attribution and identify changes when sharing the adapted data. The authors do not endorse this app. The license does not grant rights to reproduce news articles or their photographs.

The [derived CSV](../secureherai-api/src/main/resources/historical/districts.csv) contains district, period and retained news record count. The [manifest](../secureherai-api/src/main/resources/historical/manifest.json) records the source hash, version, and selection totals. No raw workbook or identifiable article content is bundled.

## Reproduce

Use Python 3 with `requests` installed. From the repository root run `python -B research/districts.py` to retrieve the public workbook in memory. A hash mismatch stops the import. Review any new version before changing the expected hash. Run `python -B research/test_districts.py` for offline checks.

The December 14, 2026 build retained 705 of 883 source rows, grouped into 72 rows covering 46 districts. We normalized whitespace and district spelling variants. We excluded four ambiguous districts and one invalid date. We removed 27 potential duplicates by repeated district and day, normalized Bangla headline, or sufficiently specific article URL. Generic outlet URLs often repeat, so a shared domain alone is insufficient. This conservative heuristic can combine distinct incidents on the same day and can miss coverage of one event under different dates. Counts describe selected news records. They cannot establish unique people or crimes.

We grouped the incident year into 2020-2022 and 2023-2024, then suppressed groups below five records, excluding 146 more rows. The periods differ in length. The publisher gives the dataset publication date separately. The spreadsheet does not establish a reliable publication date per article. The source lacks representative sampling, population denominators and consistent news coverage. Do not interpret differences as risk rankings, incidence rates or trends. No incident-level corroboration is implied. The app omits photographs and precise pins because this source supports only district context.

## Monthly district history

V27 adds annual counts starting in 2025. A scheduled task reads The Daily Star annual sitemaps, deduplicates crime-section URLs by article ID and normalized URL title within the year, and counts those naming a single district in the URL. It matches English names and common aliases. A mention can refer to a court, arrest or institution. It does not establish incident location. Results are incomplete measures of news coverage, unsuitable for comparing safety across districts or with the earlier workbook.

Counts below five are suppressed. The API checks on startup after ten minutes, then daily, and refreshes the current year once per month in Bangladesh time. It finalizes past years on the first successful run after year end. Truncated indexes, gaps in sitemap numbering and drops above 10% in the annual total preserve prior totals pending a successful retry. Manual decisions take precedence over automatic changes. Imported articles never enter the report feed, map pins or alerts.

## Editorial workflow

After a backend restart, Flyway V25 creates isolated archive tables. In an administrator session open **Reports > District history > Review archive > Stage dataset**. Check the district and period against the CSV. Publish individual summaries only after checking the count, attribution, and disclosure risk. Reimporting the same file keeps decisions and corrections. A changed source count requires a new review. Withdrawal hides an entry, while removal also clears its feedback and prevents reimport from bringing it back. Corrections under five records must be withdrawn.

Readers can send a private correction. Administrators review these under **Corrections only**. Resolve notes after checking them. A report owner can privately reference one published summary from report details. A transfer clears the link. The reference never publishes the report or changes the count. Archive records do not feed community pins, routing, report density, trip warnings, SOS or push delivery.

For a disposable database only, set `SECUREHER_SMOKE_ARCHIVE=1` together with the existing smoke administrator token to exercise import, publication, corrections, private linking, stale updates and suppression. That test assumes an empty archive and removes a test entry.

## District map boundaries

Bangladesh Bureau of Statistics (BBS) and OCHA ROAP, 2020 Bangladesh ADM2 via [geoBoundaries gbOpen](https://www.geoboundaries.org/api/current/gbOpen/BGD/ADM2/), BGD-ADM2-16705992, [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/). The [simplified source](https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/BGD/ADM2/geoBoundaries-BGD-ADM2_simplified.geojson) was adapted for all 64 districts, with spelling normalized, geometry converted to multipolygons and coordinates rounded to five decimals. No boundaries represent incident locations. The application joins these shapes only to published summaries.
