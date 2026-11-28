from __future__ import annotations

import pytest

from app.validation import iban_country, normalize_iban, platform_fee_cents


def test_normalize_iban_strips_spaces_and_uppercases():
    assert normalize_iban("be62 5100 0754 7061") == "BE62510007547061"


def test_iban_country():
    assert iban_country("BE62510007547061") == "BE"


@pytest.mark.parametrize("bad", ["BE00510007547061", "", "BE62", "1234567890123456", "BE62-5100-0754-7061!"])
def test_normalize_iban_rejects_bad_checksum_or_shape(bad):
    with pytest.raises(ValueError):
        normalize_iban(bad)


@pytest.mark.parametrize(
    ("amount", "pct", "fee"), [(2500, 10, 250), (999, 10, 100), (1, 10, 0), (5, 10, 1), (2500, 0, 0)]
)
def test_platform_fee_rounds_half_up(amount, pct, fee):
    assert platform_fee_cents(amount, pct) == fee
