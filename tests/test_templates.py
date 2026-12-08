"""Template API, owner isolation and transactional example creation."""

from pathlib import Path

from sqlalchemy import delete, select, text, update
from test_auth import PASSWORD, AuthTestCase

from database import User, UserTemplate
from template_defaults import (
    DEFAULT_TEMPLATE_NAME,
    DEFAULT_TEMPLATE_PROMPT,
    POSTGRES_TEMPLATE_STATEMENTS,
)


class TemplateTests(AuthTestCase):
    async def asyncSetUp(self):
        await super().asyncSetUp()
        async with self.engine.begin() as conn:
            await conn.execute(text("PRAGMA foreign_keys=ON"))
        token = await self.login()
        self.assertEqual((await self.verify(token)).status_code, 200)

    async def test_each_new_account_has_one_private_editable_example(self):
        result = await self.client.get("/templates")
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.headers["cache-control"], "no-store")
        (template,) = result.json()
        self.assertEqual(template["name"], DEFAULT_TEMPLATE_NAME)
        self.assertEqual(template["prompt"], DEFAULT_TEMPLATE_PROMPT)
        self.assertIsNotNone(template["updated_at"])
        async with self.sessions() as db:
            examples = (await db.scalars(select(UserTemplate))).all()
            self.assertEqual(len(examples), 2)
            self.assertNotEqual(examples[0].id, examples[1].id)

        edited = await self.client.put(
            f"/templates/{template['id']}",
            json={"name": "Мой первичный приём", "prompt": "Собственная инструкция."},
        )
        self.assertEqual(edited.status_code, 200, edited.text)
        await self.client.post("/auth/logout")
        token = await self.login()
        await self.verify(token)
        items = (await self.client.get("/templates")).json()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["prompt"], "Собственная инструкция.")

    async def test_create_read_update_persist_and_order_by_modification(self):
        prompt = "  Жалобы:\n\nШағымдары:\n\nChief Complaint:\n"
        created = await self.client.post(
            "/templates", json={"name": "Три языка", "prompt": prompt}
        )
        self.assertEqual(created.status_code, 201, created.text)
        saved = created.json()
        self.assertEqual(saved["prompt"], prompt)
        read = await self.client.get(f"/templates/{saved['id']}")
        self.assertEqual(read.json(), saved)
        changed = await self.client.put(
            f"/templates/{saved['id']}",
            json={"name": "Обновлённый", "prompt": prompt + "Plan:"},
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertEqual(changed.json()["created_at"], saved["created_at"])
        self.assertGreaterEqual(changed.json()["updated_at"], saved["updated_at"])
        # The next request uses a new DB session, not a frontend cache.
        listed = (await self.client.get("/templates")).json()
        self.assertEqual(len(listed), 2)
        self.assertEqual(listed[0], changed.json())

    async def test_foreign_and_missing_templates_return_404(self):
        async with self.sessions() as db:
            foreign_id = await db.scalar(
                select(UserTemplate.id).where(UserTemplate.user_id == "other")
            )
        for template_id in (foreign_id, "missing"):
            result = await self.client.get(f"/templates/{template_id}")
            self.assertEqual(result.status_code, 404)
            result = await self.client.put(
                f"/templates/{template_id}", json={"name": "Чужой", "prompt": "Текст"}
            )
            self.assertEqual(result.status_code, 404)
            result = await self.client.delete(f"/templates/{template_id}")
            self.assertEqual(result.status_code, 404)
        result = await self.client.post(
            "/templates",
            json={"name": "Название", "prompt": "Текст", "user_id": "other"},
        )
        self.assertEqual(result.status_code, 422)

    async def test_delete_own_template_persists(self):
        (template,) = (await self.client.get("/templates")).json()
        path = f"/templates/{template['id']}"
        blocked = await self.client.delete(
            path, headers={"Origin": "https://untrusted.example"}
        )
        self.assertEqual(blocked.status_code, 403)
        result = await self.client.delete(path)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json(), {"status": "template_deleted"})
        self.assertEqual((await self.client.get(path)).status_code, 404)
        self.assertEqual((await self.client.delete(path)).status_code, 404)
        self.assertEqual((await self.client.get("/templates")).json(), [])
        async with self.sessions() as db:
            (remaining,) = (await db.scalars(select(UserTemplate))).all()
            self.assertEqual(remaining.user_id, "other")

    async def test_validation_and_limits_apply_to_create_and_update(self):
        template_id = (await self.client.get("/templates")).json()[0]["id"]
        invalid = [
            {"name": "", "prompt": "Текст"},
            {"name": "\n\t ", "prompt": "Текст"},
            {"name": "Я" * 121, "prompt": "Текст"},
            {"name": "Название", "prompt": ""},
            {"name": "Название", "prompt": "\n\t "},
            {"name": "Название", "prompt": "Я" * 15001},
        ]
        for payload in invalid:
            for method, url in (
                (self.client.post, "/templates"),
                (self.client.put, f"/templates/{template_id}"),
            ):
                result = await method(url, json=payload)
                self.assertEqual(result.status_code, 422, result.text)
        result = await self.client.post(
            "/templates", json={"name": "Я" * 120, "prompt": "Қ" * 15000}
        )
        self.assertEqual(result.status_code, 201, result.text)

    async def test_auth_password_and_origin_protection(self):
        result = await self.client.post(
            "/templates",
            headers={"Origin": "https://untrusted.example"},
            json={"name": "Название", "prompt": "Текст"},
        )
        self.assertEqual(result.status_code, 403)
        async with self.sessions() as db:
            await db.execute(
                update(User)
                .where(User.id == "doctor")
                .values(is_temporary_password=True)
            )
            await db.commit()
        self.assertEqual((await self.client.get("/templates")).status_code, 403)
        await self.client.post("/auth/logout")
        for method, path in (
            (self.client.get, "/templates"),
            (self.client.get, "/templates/missing"),
            (self.client.post, "/templates"),
            (self.client.put, "/templates/missing"),
        ):
            kwargs = (
                {}
                if method == self.client.get
                else {"json": {"name": "Название", "prompt": "Текст"}}
            )
            self.assertEqual((await method(path, **kwargs)).status_code, 401)

    async def test_registration_and_raw_insert_seed_in_the_account_transaction(self):
        result = await self.client.post(
            "/auth/register",
            json={
                "email": "new@clinic.kz",
                "password": PASSWORD,
                "full_name": "New Doctor",
            },
        )
        self.assertEqual(result.status_code, 200, result.text)
        user_id = result.json()["user_id"]
        async with self.sessions() as db:
            items = (
                await db.scalars(
                    select(UserTemplate).where(UserTemplate.user_id == user_id)
                )
            ).all()
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0].prompt, DEFAULT_TEMPLATE_PROMPT)
            # Raw SQL (as in DBeaver) bypasses the registration handler and ORM events.
            await db.execute(
                text("""INSERT INTO users
                (id, email, hashed_password, full_name, role, total_consultations,
                 total_audio_sec, is_active, is_temporary_password, created_at)
                VALUES ('raw', 'raw@clinic.kz', 'unused', 'Raw', 'doctor', 0, 0, true, false, CURRENT_TIMESTAMP)""")
            )
            self.assertIsNotNone(
                await db.scalar(
                    select(UserTemplate).where(UserTemplate.user_id == "raw")
                )
            )
            await db.rollback()
        async with self.sessions() as db:
            self.assertIsNone(await db.get(User, "raw"))
            self.assertIsNone(
                await db.scalar(
                    select(UserTemplate).where(UserTemplate.user_id == "raw")
                )
            )
            # Deleting an account also deletes its template through the FK.
            await db.execute(delete(User).where(User.id == user_id))
            await db.commit()
            self.assertIsNone(
                await db.scalar(
                    select(UserTemplate).where(UserTemplate.user_id == user_id)
                )
            )

    async def test_schema_creation_does_not_reset_edited_examples(self):
        async with self.sessions() as db:
            await db.execute(
                update(UserTemplate)
                .where(UserTemplate.user_id == "doctor")
                .values(prompt="Изменено")
            )
            await db.commit()
        from database import Base

        async with self.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        items = (await self.client.get("/templates")).json()
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["prompt"], "Изменено")


def test_dbeaver_schema_and_application_use_identical_default_triggers():
    root = Path(__file__).resolve().parents[1]
    migration = (root / "migrations/001_user_templates.sql").read_text()
    schema = (root / "schema.sql").read_text()
    for statement in POSTGRES_TEMPLATE_STATEMENTS:
        assert statement in migration
    assert migration in schema
