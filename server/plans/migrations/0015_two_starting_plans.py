from django.db import migrations


def drop_unused_third_plan(apps, schema_editor):
    """BERA sells two plans. The third starting plan goes only while nobody has touched it: still
    hidden, no price set and no subscribers."""
    Plan = apps.get_model("plans", "Plan")
    Subscription = apps.get_model("plans", "Subscription")
    untouched = Plan.objects.filter(name="Scale", display_order=3, status="hidden", price_usd=None)
    for plan in untouched:
        if not Subscription.objects.filter(plan=plan).exists():
            plan.delete()


class Migration(migrations.Migration):
    dependencies = [("plans", "0014_drop_token_cap")]
    operations = [migrations.RunPython(drop_unused_third_plan, migrations.RunPython.noop)]
