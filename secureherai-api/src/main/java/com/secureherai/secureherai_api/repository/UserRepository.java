package com.secureherai.secureherai_api.repository;

import com.secureherai.secureherai_api.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.UUID;
import java.time.LocalDateTime;

@Repository
public interface UserRepository extends JpaRepository<User, UUID> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    @org.springframework.data.jpa.repository.Query("select u from User u where u.id = :id")
    Optional<User> lockById(@org.springframework.data.repository.query.Param("id") UUID id);

    Optional<User> findByEmail(String email);
    java.util.List<User> findByRole(User.Role role);
    Optional<User> findByGoogleSubject(String googleSubject);
    Optional<User> findByFirebaseUid(String firebaseUid);
    Optional<User> findByPhone(String phone);
    boolean existsByEmail(String email);
    boolean existsByPhone(String phone);
    Optional<User> findByResetToken(String resetToken);
    Optional<User> findByLoginCode(String loginCode);
    
    // Now that isVerified is properly mapped to database, we can use it
    @Modifying
    @Transactional
    int deleteByIsVerifiedFalseAndCreatedAtBefore(LocalDateTime date);
}
