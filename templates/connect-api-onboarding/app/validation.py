"""Form validation for seller details. Pure functions: no Stripe, no I/O."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date

MIN_AGE = 18
_IBAN_SHAPE = re.compile(r"^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$")


class ValidationError(Exception):
    def __init__(self, errors: dict[str, str]) -> None:
        super().__init__(", ".join(f"{k}: {v}" for k, v in errors.items()))
        self.errors = errors


def normalize_iban(raw: str) -> str:
    """Uppercase, drop spaces and check the ISO 13616 mod-97 checksum."""
    iban = raw.replace(" ", "").upper()
    if not _IBAN_SHAPE.match(iban):
        raise ValueError("Enter a valid IBAN, for example BE62 5100 0754 7061")
    rearranged = iban[4:] + iban[:4]
    digits = "".join(str(int(ch, 36)) for ch in rearranged)
    if int(digits) % 97 != 1:
        raise ValueError("This IBAN's check digits are wrong; check for typos")
    return iban


def iban_country(iban: str) -> str:
    return iban[:2]


@dataclass(frozen=True)
class IndividualDetails:
    given_name: str
    surname: str
    dob: date
    line1: str
    city: str
    postal_code: str
    country: str
    business_url: str

    def __repr__(self) -> str:  # never print personal data by accident
        return "IndividualDetails(<redacted>)"


_REQUIRED = {
    "given_name": "First name is required",
    "surname": "Last name is required",
    "dob": "Date of birth is required",
    "line1": "Street address is required",
    "city": "City is required",
    "postal_code": "Postal code is required",
    "country": "Country is required",
    "business_url": "Website is required",
}


def _age(born: date, today: date) -> int:
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def parse_details(form: Mapping[str, str], today: date) -> IndividualDetails:
    values = {k: (form.get(k) or "").strip() for k in _REQUIRED}
    errors = {k: msg for k, msg in _REQUIRED.items() if not values[k]}

    dob: date | None = None
    if values["dob"]:
        try:
            dob = date.fromisoformat(values["dob"])
        except ValueError:
            errors["dob"] = "Use the format YYYY-MM-DD"
        else:
            if dob > today:
                errors["dob"] = "Date of birth can't be in the future"
            elif _age(dob, today) < MIN_AGE:
                errors["dob"] = f"Sellers must be at least {MIN_AGE}"

    if values["business_url"] and not values["business_url"].startswith("https://"):
        errors["business_url"] = "Website must start with https://"

    if errors:
        raise ValidationError(errors)
    assert dob is not None
    return IndividualDetails(
        given_name=values["given_name"],
        surname=values["surname"],
        dob=dob,
        line1=values["line1"],
        city=values["city"],
        postal_code=values["postal_code"],
        country=values["country"].upper(),
        business_url=values["business_url"],
    )


def platform_fee_cents(amount_cents: int, percent: int) -> int:
    """Platform fee in cents, rounded half up (999 at 10% -> 100)."""
    return (amount_cents * percent + 50) // 100
