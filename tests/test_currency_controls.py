"""Guard against bypassing the shared currency control in Vue forms."""
import re
import unittest
from pathlib import Path


class CurrencyControls(unittest.TestCase):
    def test_currency_fields_do_not_use_native_selects(self):
        offenders = []
        for path in sorted((Path(__file__).resolve().parents[1] / "ui").rglob("*.vue")):
            for tag in re.findall(r"<select\b[^>]*>.*?</select>", path.read_text(), re.S):
                if re.search(r'v-model="(?:[\w.]*currency|unit)"|v-for="\w+ in currencies"', tag, re.I):
                    offenders.append(path.name)
        self.assertEqual(offenders, [], "Currency fields must open the shared bottom sheet")


if __name__ == "__main__":
    unittest.main()
