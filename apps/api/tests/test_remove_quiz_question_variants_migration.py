import importlib.util
from pathlib import Path

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect, text


def _load_migration_module():
    path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "0088_remove_quiz_question_variants.py"
    )
    spec = importlib.util.spec_from_file_location(
        "migration_0088_remove_quiz_question_variants", path
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load remove quiz question variants migration")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_upgrade_drops_variant_columns_and_mutation_settings():
    engine = create_engine("sqlite:///:memory:")
    with engine.begin() as connection:
        connection.execute(
            text(
                """
                CREATE TABLE palace_quiz_questions (
                    id INTEGER PRIMARY KEY,
                    stem TEXT NOT NULL,
                    needs_mutation BOOLEAN NOT NULL DEFAULT 0,
                    active_variant_id VARCHAR(32) NOT NULL DEFAULT 'original',
                    variant_history_json TEXT NOT NULL DEFAULT '[]',
                    mutation_attempt_count INTEGER NOT NULL DEFAULT 0,
                    consecutive_correct_count INTEGER NOT NULL DEFAULT 0,
                    last_answer_duration_ms INTEGER,
                    variant_activated_at DATETIME,
                    mutation_marked_at DATETIME
                )
                """
            )
        )
        connection.execute(
            text(
                """
                CREATE TABLE quiz_attempt_events (
                    id INTEGER PRIMARY KEY,
                    question_id INTEGER,
                    question_version_id VARCHAR(32)
                )
                """
            )
        )
        connection.execute(
            text("CREATE TABLE app_settings (key VARCHAR(120) PRIMARY KEY, value TEXT)")
        )
        connection.execute(
            text(
                "INSERT INTO app_settings (key, value) VALUES "
                "('quiz_mutation_min_attempts', '3'),"
                "('quiz_mutation_min_consecutive_correct', '3'),"
                "('quiz_mutation_max_duration_ms', '5000'),"
                "('daily_new_limit', '20')"
            )
        )

        migration = _load_migration_module()
        ctx = MigrationContext.configure(connection)
        with Operations.context(ctx):
            migration.upgrade()

        qcols = {c["name"] for c in inspect(connection).get_columns("palace_quiz_questions")}
        ecols = {c["name"] for c in inspect(connection).get_columns("quiz_attempt_events")}
        assert qcols == {"id", "stem"}
        assert ecols == {"id", "question_id"}

        remaining_keys = {
            row[0] for row in connection.execute(text("SELECT key FROM app_settings")).fetchall()
        }
        assert remaining_keys == {"daily_new_limit"}
