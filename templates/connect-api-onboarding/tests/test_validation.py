from __future__ import annotations

from datetime import date

import pytest

from app.validation import ValidationError, iban_country, normalize_iban, parse_details, platform_fee_cents

TODAY = date(2026, 11, 27)
VALID = {
    "given_name": "Jenny",
    "surname": "Rosen",
    "dob": "1901-01-01",
    "line1": "address_full_match",
    "city": "Brussels",
    "postal_code": "1000",
    "country": "BE",
    "business_url": "https://github.com/LuisEduardoGE/stripe-templates",
}


def test_normalize_iban_strips_spaces_and_uppercases():
    assert normalize_iban("be62 5100 0754 7061") == "BE62510007547061"


def test_iban_country():
    assert iban_country("BE62510007547061") == "BE"


@pytest.mark.parametrize("bad", ["BE00510007547061", "", "BE62", "1234567890123456", "BE62-5100-0754-7061!"])
def test_normalize_iban_rejects_bad_checksum_or_shape(bad):
    with pytest.raises(ValueError):
        normalize_iban(bad)


def test_parse_details_valid():
    d = parse_details(VALID, TODAY)
    assert (d.given_name, d.surname, d.dob, d.country) == ("Jenny", "Rosen", date(1901, 1, 1), "BE")


def test_parse_details_strips_whitespace():
    d = parse_details({**VALID, "given_name": "  Jenny "}, TODAY)
    assert d.given_name == "Jenny"


def test_parse_details_missing_field():
    with pytest.raises(ValidationError) as exc:
        parse_details({**VALID, "given_name": ""}, TODAY)
    assert set(exc.value.errors) == {"given_name"}


@pytest.mark.parametrize("dob", ["2030-01-01", "2010-06-01", "not-a-date"])
def test_parse_details_rejects_future_minor_or_invalid_dob(dob):
    with pytest.raises(ValidationError) as exc:
        parse_details({**VALID, "dob": dob}, TODAY)
    assert "dob" in exc.value.errors


@pytest.mark.parametrize("url", ["github.com/x", "http://insecure.example", "javascript:alert(1)"])
def test_parse_details_requires_https_url(url):
    with pytest.raises(ValidationError) as exc:
        parse_details({**VALID, "business_url": url}, TODAY)
    assert "business_url" in exc.value.errors


def test_parse_details_collects_all_errors():
    with pytest.raises(ValidationError) as exc:
        parse_details({**VALID, "surname": "", "city": ""}, TODAY)
    assert set(exc.value.errors) == {"surname", "city"}


@pytest.mark.parametrize(
    ("amount", "pct", "fee"), [(2500, 10, 250), (999, 10, 100), (1, 10, 0), (5, 10, 1), (2500, 0, 0)]
)
def test_platform_fee_rounds_half_up(amount, pct, fee):
    assert platform_fee_cents(amount, pct) == fee
