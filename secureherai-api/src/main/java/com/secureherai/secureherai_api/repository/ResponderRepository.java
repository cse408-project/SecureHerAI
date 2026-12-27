package com.secureherai.secureherai_api.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.secureherai.secureherai_api.entity.Responder;

@Repository
public interface ResponderRepository extends JpaRepository<Responder, UUID> {

    Optional<Responder> findByUserId(UUID userId);

    boolean existsByBadgeNumber(String badgeNumber);

    boolean existsByBadgeNumberIgnoreCase(String badgeNumber);
    boolean existsByBadgeNumberIgnoreCaseAndUserIdNot(String badgeNumber, UUID userId);

    @Query("SELECT r FROM Responder r JOIN FETCH r.user WHERE r.status = :status AND r.isActive = true")
    List<Responder> findByStatusAndIsActiveTrue(@Param("status") Responder.Status status);

    @Query("SELECT r FROM Responder r WHERE r.responderType = :type AND r.isActive = true")
    List<Responder> findByResponderTypeAndIsActiveTrue(@Param("type") Responder.ResponderType type);

    @Query("SELECT r FROM Responder r WHERE r.status = :status AND r.responderType = :type AND r.isActive = true")
    List<Responder> findByStatusAndResponderTypeAndIsActiveTrue(
            @Param("status") Responder.Status status,
            @Param("type") Responder.ResponderType type);

    @Modifying
    @org.springframework.transaction.annotation.Transactional
    @Query("DELETE FROM Responder r WHERE r.userId = :userId")
    void deleteByUserId(@Param("userId") UUID userId);

    @Query("SELECT r FROM Responder r WHERE r.badgeNumber = :badgeNumber")
    Optional<Responder> findByBadgeNumber(@Param("badgeNumber") String badgeNumber);

    /**
     * Search responders by badge number, name (from user), or branch name
     * Returns only active responders, excludes the current responder
     */
    @Query("""
            select r from Responder r join fetch r.user u
            where r.isActive=true and r.userId<>:excludeResponderId and r.status=AVAILABLE
              and u.isEnabled=true and u.role=RESPONDER and
              (lower(r.badgeNumber) like lower(concat('%', :query, '%'))
                or lower(u.fullName) like lower(concat('%', :query, '%'))
                or lower(r.branchName) like lower(concat('%', :query, '%')))
            order by u.generated, u.fullName, u.id
            """)
    List<Responder> searchResponders(@Param("query") String query,
            @Param("excludeResponderId") UUID excludeResponderId, org.springframework.data.domain.Pageable page);

    /**
     * Get all active responders except the current one
     */
    @Query("SELECT r FROM Responder r WHERE r.isActive = true AND r.userId != :excludeResponderId")
    List<Responder> findAllActiveExcept(@Param("excludeResponderId") UUID excludeResponderId);

    /**
     * Find responders by list of IDs
     */
    @Query("SELECT r FROM Responder r JOIN FETCH r.user WHERE r.userId IN :responderIds")
    List<Responder> findByUserIdIn(@Param("responderIds") List<UUID> responderIds);
}
