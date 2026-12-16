-- Account erasure (ADR 0023): a draft never reached the city hall, so it is not a public record and may be
-- deleted with its timeline. The history of a submitted case stays append-only, as before.
CREATE FUNCTION case_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND EXISTS (SELECT 1 FROM civic_case WHERE id = OLD.case_id AND status = 'DRAFT') THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'insufficient_privilege';
END;
$$;

DROP TRIGGER case_event_append_only ON case_event;

CREATE TRIGGER case_event_append_only
    BEFORE UPDATE OR DELETE ON case_event
    FOR EACH ROW EXECUTE FUNCTION case_event_guard();
