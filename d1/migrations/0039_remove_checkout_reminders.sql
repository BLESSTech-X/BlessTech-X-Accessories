-- Remove the abandoned checkout reminder workflow and its stored customer data.
DROP TABLE IF EXISTS checkout_reminders;
DELETE FROM communication_automations WHERE automation_key = 'checkout_reminder';
