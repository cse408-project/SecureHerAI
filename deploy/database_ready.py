"""Short read-only check before starting a new pilot release."""
import os
import sys
import psycopg2


def database_ready():
    env = os.environ
    try:
        db = psycopg2.connect(
            env["SPRING_DATASOURCE_URL"].removeprefix("jdbc:"),
            user=env["SPRING_DATASOURCE_USERNAME"],
            password=env["SPRING_DATASOURCE_PASSWORD"],
            sslmode="verify-full",
            sslrootcert=env["DB_SSL_ROOT_CERT"],
            connect_timeout=8,
        )
        try:
            db.set_session(readonly=True)
            with db.cursor() as cursor:
                cursor.execute("select 1")
                return cursor.fetchone() == (1,)
        finally:
            db.close()
    except (KeyError, psycopg2.Error):
        print("Pilot database unavailable. Waiting for the next deployment check.")
        return False


if __name__ == "__main__":
    sys.exit(0 if database_ready() else 1)
