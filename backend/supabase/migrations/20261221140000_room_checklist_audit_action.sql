-- Per-room checklists (D-51): a new audit action. Kept in its own migration because a new enum
-- value can't be used in the transaction that adds it.
alter type public.audit_action add value if not exists 'checklist_published';
