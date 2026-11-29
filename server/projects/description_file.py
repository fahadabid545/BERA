"""The job description file a person uploaded, kept in private storage next to the project. One
file per project: a new upload replaces the old one, and deleting the project removes it."""

import privatefiles
from core.errors import AppError
from privatefiles import StorageUnavailable, StoredFileMissing

from .deletion import register_project_data
from .models import Project

NO_FILE_CODE = "no_description_file"
STORAGE_DOWN_MESSAGE = "The file could not be saved. Try again soon."


def save_description_file(project, name, data):
    """Stores the original file and remembers its name."""
    try:
        privatefiles.save_file(
            privatefiles.key_for_description(project.company_id, project.pk), data
        )
    except StorageUnavailable:
        raise AppError("storage_unavailable", STORAGE_DOWN_MESSAGE, status_code=503) from None
    Project.objects.filter(pk=project.pk).update(description_file_name=name)


def read_description_file(project):
    """(bytes, file name) of the stored original."""
    if not project.description_file_name:
        raise AppError(NO_FILE_CODE, "This project has no job description file.", status_code=404)
    try:
        data = privatefiles.read_file(
            privatefiles.key_for_description(project.company_id, project.pk)
        )
    except StoredFileMissing:
        raise AppError(
            NO_FILE_CODE, "This project has no job description file.", status_code=404
        ) from None
    except StorageUnavailable:
        raise AppError(
            "storage_unavailable", "The file could not be read. Try again soon.", status_code=503
        ) from None
    return data, project.description_file_name


def _remove_for_project(company_id, project_id):
    privatefiles.delete_file(privatefiles.key_for_description(company_id, project_id))


register_project_data("DescriptionFile", _remove_for_project)
