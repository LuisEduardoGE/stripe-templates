"""Input validation. Pure functions: no Stripe, no I/O."""

from __future__ import annotations

import re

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


def platform_fee_cents(amount_cents: int, percent: int) -> int:
    """Platform fee in cents, rounded half up (999 at 10% -> 100)."""
    return (amount_cents * percent + 50) // 100
