import re
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError

_ph = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _ph.check_needs_rehash(password_hash)
    except InvalidHashError:
        return True


def validate_password_strength(password: str) -> tuple[bool, list[str]]:
    errors: list[str] = []
    if not password or len(password) < 10:
        errors.append("Parola trebuie să conțină cel puțin 10 caractere.")
    if not re.search(r"[A-Z]", password or ""):
        errors.append("Parola trebuie să conțină cel puțin o literă mare (A-Z).")
    if not re.search(r"[a-z]", password or ""):
        errors.append("Parola trebuie să conțină cel puțin o literă mică (a-z).")
    if not re.search(r"\d", password or ""):
        errors.append("Parola trebuie să conțină cel puțin o cifră (0-9).")
    if not re.search(r"[^A-Za-z0-9]", password or ""):
        errors.append("Parola trebuie să conțină cel puțin un caracter special.")
    return (len(errors) == 0, errors)
