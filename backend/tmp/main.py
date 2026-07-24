import asyncio
import random
import string

from redis.asyncio import Redis

# Local Redis
REDIS_URL = "redis://localhost:6379/0"

# Azure Redis example:
REDIS_URL = "redis://default:8Pmgyxy46rQQDe3vqdNkopuHASaSkOY5@pristine-surreal-drain-49909.db.redis.io:10840"


async def main():
    redis = Redis.from_url(
        REDIS_URL,
        decode_responses=True,
    )

    try:
        await redis.ping()
        print("✅ Connected to Redis")

        key = "test:" + "".join(random.choices(string.ascii_lowercase, k=8))
        value = "".join(random.choices(string.ascii_letters + string.digits, k=16))

        await redis.set(key, value)
        print(f"✅ SET {key} = {value}")

        result = await redis.get(key)
        print(f"✅ GET {key} = {result}")

    finally:
        await redis.aclose()
        print("🔌 Connection closed")


if __name__ == "__main__":
    asyncio.run(main())