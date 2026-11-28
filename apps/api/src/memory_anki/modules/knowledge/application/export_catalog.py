from sqlalchemy.orm import Session

from memory_anki.infrastructure.db._tables.knowledge import Chapter, Subject


def read_export_hierarchy(session: Session) -> dict:
    with session.no_autoflush:
        subjects = session.query(Subject).order_by(Subject.sort_order, Subject.id).all()
        chapters = session.query(Chapter).order_by(Chapter.sort_order, Chapter.id).all()
        return {
            "subjects": [{"id": row.id, "name": row.name} for row in subjects],
            "chapters": [
                {"id": row.id, "name": row.name, "subject_id": row.subject_id,
                 "parent_id": row.parent_id}
                for row in chapters
            ],
        }
