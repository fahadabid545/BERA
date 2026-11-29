from django.db import migrations, models


def number_existing_projects(apps, schema_editor):
    """Every company's projects are numbered in the order they were created."""
    Project = apps.get_model("projects", "Project")
    counters = {}
    for project in Project.objects.order_by("created_at", "id"):
        counters[project.company_id] = counters.get(project.company_id, 0) + 1
        Project.objects.filter(pk=project.pk).update(number=counters[project.company_id])


class Migration(migrations.Migration):

    dependencies = [
        ("companies", "0007_daily_company_removal"),
        ("projects", "0017_project_access"),
    ]

    operations = [
        migrations.AddField(
            model_name="project",
            name="number",
            field=models.PositiveIntegerField(null=True),
        ),
        migrations.RunPython(number_existing_projects, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="project",
            name="number",
            field=models.PositiveIntegerField(editable=False),
        ),
        migrations.AddConstraint(
            model_name="project",
            constraint=models.UniqueConstraint(
                fields=("company", "number"), name="project_number_in_company"
            ),
        ),
    ]
