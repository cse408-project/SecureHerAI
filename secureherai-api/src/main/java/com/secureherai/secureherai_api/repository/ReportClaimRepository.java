package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.entity.ReportClaim;
import com.secureherai.secureherai_api.entity.ReportClaim.Status;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ReportClaimRepository extends JpaRepository<ReportClaim, UUID> {
    Optional<ReportClaim> findByReportIdAndClaimantId(UUID reportId, UUID claimantId);
    Optional<ReportClaim> findByIdAndReportId(UUID id, UUID reportId);
    List<ReportClaim> findByReportIdOrderByUpdatedAtDesc(UUID reportId);
    List<ReportClaim> findTop50ByClaimantIdOrderByUpdatedAtDesc(UUID claimantId);
    boolean existsByReportIdAndClaimantIdAndStatus(UUID reportId, UUID claimantId, Status status);

    @Query("""
            select c from ReportClaim c, IncidentReport r
            where c.reportId = r.id and r.userId = :author and c.status = :status
            order by c.updatedAt desc
            """)
    List<ReportClaim> findForAuthor(UUID author, Status status, org.springframework.data.domain.Pageable page);
}
