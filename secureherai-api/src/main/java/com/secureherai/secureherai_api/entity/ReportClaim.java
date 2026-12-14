package com.secureherai.secureherai_api.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "report_claims", uniqueConstraints = @UniqueConstraint(columnNames = {"report_id", "claimant_id"}))
@Getter
@Setter
public class ReportClaim {
    public enum Status { PENDING, APPROVED, DECLINED, WITHDRAWN, REMOVED, LEFT }

    @Id
    private UUID id = UUID.randomUUID();

    @Column(name = "report_id", nullable = false)
    private UUID reportId;

    @Column(name = "claimant_id", nullable = false)
    private UUID claimantId;

    @Column(nullable = false, length = 1000)
    private String note = "";

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Status status;

    @Column(nullable = false)
    private boolean attributed;

    @Column(nullable = false)
    private boolean muted;

    @Column(nullable = false)
    private boolean flagged;

    @Column(name = "transfer_from")
    private UUID transferFrom;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();
}
