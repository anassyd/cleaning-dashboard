-- Staff management (D-50): two new audit actions. Kept in their own migration because a new enum
-- value can't be used in the transaction that adds it.
alter type public.audit_action add value if not exists 'staff_created';
alter type public.audit_action add value if not exists 'staff_updated';
