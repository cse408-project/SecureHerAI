alter table responder_documents
    add column field_comparison_consent boolean not null default false,
    add constraint staff_comparison_requires_cloud_consent
        check (not field_comparison_consent or cloud_consent);
