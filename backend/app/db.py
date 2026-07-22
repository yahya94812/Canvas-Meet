"""
Placeholder DB layer.

Swap these out for real implementations (SQLAlchemy, Motor/PyMongo, Prisma, etc.)
Keeping a thin repository-style interface here means routes/auth.py never has
to change when you plug in a real database.
"""

from app.schemas import UserOut


async def get_user_by_email(email: str) -> UserOut | None:
    """
    TODO: replace with real DB lookup.
    e.g. SELECT * FROM users WHERE email = :email
    """
    print(f"[db.get_user_by_email] placeholder lookup for {email}")
    return None


async def upsert_user(name: str, email: str, profile_pic_url: str | None) -> UserOut:
    """
    TODO: replace with real DB upsert (insert if new, update if existing).
    e.g. INSERT INTO users (...) VALUES (...) ON CONFLICT (email) DO UPDATE ...
    """
    print(f"[db.upsert_user] placeholder upsert for {email} ({name})")
    return UserOut(name=name, email=email, profile_pic_url=profile_pic_url)