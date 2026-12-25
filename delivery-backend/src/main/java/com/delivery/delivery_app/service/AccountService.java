package com.delivery.delivery_app.service;

import com.delivery.delivery_app.dto.AccountUpdateRequest;
import com.delivery.delivery_app.dto.UserDto;
import com.delivery.delivery_app.entity.UserEntity;
import com.delivery.delivery_app.repository.UserRepository;
import com.delivery.delivery_app.util.PhoneNumberNormalizer;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Self-service changes to the connected account: name, login phone and password. */
@Service
@Transactional
public class AccountService {
    private static final int MIN_PASSWORD_LENGTH = 6;

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;

    public AccountService(UserRepository userRepository, PasswordEncoder passwordEncoder) {
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional(readOnly = true)
    public UserDto getProfile(Long userId) {
        return toDto(getUser(userId));
    }

    public UserDto update(Long userId, AccountUpdateRequest request) {
        UserEntity user = getUser(userId);
        // The current password is checked first, so nobody holding an open
        // session can probe which phone numbers belong to other accounts.
        if (isBlank(request.currentPassword()) || !passwordEncoder.matches(request.currentPassword(), user.getPassword())) {
            throw new IllegalArgumentException("Mot de passe actuel incorrect.");
        }
        if (isBlank(request.name())) {
            throw new IllegalArgumentException("Le nom est obligatoire.");
        }
        if (isBlank(request.phone())) {
            throw new IllegalArgumentException("Le téléphone est obligatoire.");
        }
        String phone = PhoneNumberNormalizer.normalize(request.phone());
        // Disabled accounts count too: a driver may be reactivated later.
        // Keeping one's own phone is always allowed: phones were never unique,
        // so an older account may already share it.
        boolean phoneChanged = !phone.equals(PhoneNumberNormalizer.normalize(user.getPhone()));
        boolean phoneTaken = phoneChanged && userRepository.findAllByPhone(phone).stream()
                .anyMatch(other -> !other.getId().equals(userId));
        if (phoneTaken) {
            throw new IllegalArgumentException("Ce numéro est déjà utilisé par un autre compte.");
        }
        String newPassword = request.newPassword();
        if (!isBlank(newPassword) && newPassword.length() < MIN_PASSWORD_LENGTH) {
            throw new IllegalArgumentException("Le nouveau mot de passe doit contenir au moins 6 caractères.");
        }

        user.setName(request.name().trim());
        user.setPhone(phone);
        if (!isBlank(newPassword)) {
            user.setPassword(passwordEncoder.encode(newPassword));
        }
        return toDto(userRepository.save(user));
    }

    private UserEntity getUser(Long id) {
        return userRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Utilisateur introuvable: " + id));
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }

    private UserDto toDto(UserEntity user) {
        return new UserDto(user.getId(), user.getName(), user.getPhone(), user.getRole(), user.isActive());
    }
}
