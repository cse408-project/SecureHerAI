import csv
import json
import unittest
from districts import aggregate, OUTPUT, SHA256


def record(day, district="Dhaka", title=None):
    row = [""] * 18
    row[0], row[1], row[13], row[15] = "2020", title or str(day), district, str(day)
    row[17] = "https://news.example/"
    return row


class DistrictExport(unittest.TestCase):
    def test_small_cells_and_duplicates(self):
        rows = [record(43831 + i, "Barisal " if i % 2 else "Barishal") for i in range(5)]
        rows += [record(43831, "Barishal", "another title"), record(43831,"Dhaka","private")]
        result, stats = aggregate(rows)
        self.assertEqual(result, [("Barishal","2020-2022",5)])
        self.assertEqual(stats["possible_duplicates"],1)
        self.assertEqual(stats["suppressed_rows"],1)

    def test_bad_dates_and_locations(self):
        result, stats = aggregate([record("unknown"),record(42000),record(43831,"Ranpur")])
        self.assertEqual(result, [])
        self.assertEqual(stats["invalid_date"],1)
        self.assertEqual(stats["inconsistent_year"],1)
        self.assertEqual(stats["uncertain_district"],1)

    def test_packaged_release(self):
        with (OUTPUT/"districts.csv").open(encoding="utf8") as source:
            reader = csv.DictReader(source)
            self.assertEqual(reader.fieldnames,["district","period","records"])
            rows = list(reader)
        m = json.loads((OUTPUT/"manifest.json").read_text())
        self.assertEqual(m["source_sha256"], SHA256)
        self.assertEqual(len(rows),m["groups"])
        self.assertEqual(len(set((r["district"],r["period"]) for r in rows)),len(rows))
        self.assertEqual(len(set(r["district"] for r in rows)),m["districts"])
        self.assertTrue(all(int(r["records"])>=5 and r["period"] in ("2020-2022","2023-2024") for r in rows))
        self.assertEqual(sum(int(r["records"]) for r in rows),m["included_rows"])
        self.assertEqual(sum(m[k] for k in ("included_rows","suppressed_rows","possible_duplicates",
            "invalid_date","uncertain_district")),m["source_rows"])


if __name__ == "__main__":
    unittest.main()
