from __future__ import annotations

from app.api import MAX_UPLOAD_BYTES

PNG = b"\x89PNG\r\n\x1a\nfake"


def png(name: str = "id.png", data: bytes = PNG, mime: str = "image/png") -> tuple[str, bytes, str]:
    return (name, data, mime)


def test_bank_normalizes_iban_and_sets_default(seller, fake):
    r = seller.post("/api/onboarding/bank", json={"iban": "be62 5100 0754 7061", "holder": "Jenny Rosen"})
    assert r.status_code == 201
    assert r.json() == {"last4": "7061"}
    params, _ = fake.last("v1.external_accounts.create")
    assert params["external_account"]["account_number"] == "BE62510007547061"
    assert params["external_account"]["account_holder_name"] == "Jenny Rosen"
    assert params["default_for_currency"] is True


def test_bank_bad_checksum_is_field_error(seller, fake):
    r = seller.post("/api/onboarding/bank", json={"iban": "BE62 5100 0754 7062", "holder": "Jenny"})
    assert r.status_code == 400
    assert "check digits" in r.json()["errors"]["iban"]
    assert fake.count("v1.external_accounts.create") == 0


def test_bank_requires_holder(seller, fake):
    r = seller.post("/api/onboarding/bank", json={"iban": "BE62 5100 0754 7061", "holder": " "})
    assert r.status_code == 400
    assert "holder" in r.json()["errors"]
    assert fake.count("v1.external_accounts.create") == 0


def test_document_front_back_upload(seller, fake):
    r = seller.post(
        "/api/onboarding/documents",
        data={"document": "primary_verification"},
        files={"front": png("f.png"), "back": png("b.png")},
    )
    assert r.status_code == 204
    assert fake.count("v1.files.create") == 2
    for name, params, options in fake.calls:
        if name == "v1.files.create":
            assert options == {"stripe_account": "acct_test_1"}
            assert params["purpose"] == "identity_document"
    params, _ = fake.last("v2.accounts.update")
    doc = params["identity"]["individual"]["documents"]["primary_verification"]
    assert doc == {"type": "front_back", "front_back": {"front": "file_test_2", "back": "file_test_3"}}


def test_document_files_shape_for_passport(seller, fake):
    r = seller.post("/api/onboarding/documents", data={"document": "passport"}, files={"front": png()})
    assert r.status_code == 204
    params, _ = fake.last("v2.accounts.update")
    doc = params["identity"]["individual"]["documents"]["passport"]
    assert doc == {"type": "files", "files": ["file_test_2"]}


def test_document_rejects_unknown_key(seller, fake):
    r = seller.post("/api/onboarding/documents", data={"document": "selfie"}, files={"front": png()})
    assert r.status_code == 400
    assert "document" in r.json()["errors"]
    assert fake.count("v1.files.create") == 0


def test_document_rejects_type_and_size(seller, fake):
    r = seller.post(
        "/api/onboarding/documents",
        data={"document": "passport"},
        files={"front": png("a.txt", b"hello", "text/plain")},
    )
    assert r.status_code == 400
    assert "PNG or JPEG" in r.json()["errors"]["front"]
    big = png("big.png", b"x" * (MAX_UPLOAD_BYTES + 1))
    r = seller.post("/api/onboarding/documents", data={"document": "passport"}, files={"front": big})
    assert r.status_code == 400
    assert "10 MB" in r.json()["errors"]["front"]
    assert fake.count("v1.files.create") == 0


def test_document_requires_back_for_front_back(seller, fake):
    r = seller.post("/api/onboarding/documents", data={"document": "primary_verification"}, files={"front": png()})
    assert r.status_code == 400
    assert "back" in r.json()["errors"]
    assert fake.count("v1.files.create") == 0
