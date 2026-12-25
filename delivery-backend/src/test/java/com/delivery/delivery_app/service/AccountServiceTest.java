package com.delivery.delivery_app.service;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.delivery.delivery_app.dto.AccountUpdateRequest;
import com.delivery.delivery_app.dto.UserDto;
import com.delivery.delivery_app.entity.UserEntity;
import com.delivery.delivery_app.enums.Role;
import com.delivery.delivery_app.repository.UserRepository;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

class AccountServiceTest {
    private final UserRepository repository = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);
    private final AccountService service = new AccountService(repository, encoder);
    private final UserEntity admin = new UserEntity(1L, "Administrateur", "0600000000", "old-hash", Role.ADMIN, true);

    @BeforeEach
    void setUp() {
        when(repository.findById(1L)).thenReturn(Optional.of(admin));
        when(repository.findAllByPhone(anyString())).thenReturn(List.of());
        when(repository.save(any(UserEntity.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(encoder.matches("admin123", "old-hash")).thenReturn(true);
    }

    @Test
    void updatesNamePhoneAndPasswordWhenTheCurrentPasswordMatches() {
        when(encoder.encode("nouveau1")).thenReturn("new-hash");

        UserDto result = service.update(1L, new AccountUpdateRequest(" Karim ", "+212 6 11 22 33 44", "admin123", "nouveau1"));

        assertEquals("Karim", result.name());
        assertEquals("0611223344", result.phone());
        UserEntity saved = savedUser();
        assertEquals("new-hash", saved.getPassword());
        assertEquals(Role.ADMIN, saved.getRole());
        assertTrue(saved.isActive());
        assertEquals(1L, saved.getId());
    }

    @Test
    void keepsThePasswordWhenNoNewPasswordIsGiven() {
        service.update(1L, new AccountUpdateRequest("Administrateur", "0611223344", "admin123", ""));

        assertEquals("old-hash", savedUser().getPassword());
        verify(encoder, never()).encode(anyString());
    }

    @Test
    void acceptsKeepingItsOwnPhone() {
        when(repository.findAllByPhone("0600000000")).thenReturn(List.of(admin));

        assertDoesNotThrow(() -> service.update(1L, new AccountUpdateRequest("Administrateur", "06 00 00 00 00", "admin123", null)));
    }

    @Test
    void acceptsKeepingItsOwnPhoneEvenWhenAnOlderAccountSharesIt() {
        // Phones were never unique: a driver may already hold the admin's number.
        UserEntity sameNumberDriver = new UserEntity(5L, "Livreur test", "0600000000", "driver-hash", Role.DRIVER, true);
        when(repository.findAllByPhone("0600000000")).thenReturn(List.of(admin, sameNumberDriver));
        when(encoder.encode("nouveau1")).thenReturn("new-hash");

        service.update(1L, new AccountUpdateRequest("Administrateur", "06 00 00 00 00", "admin123", "nouveau1"));

        assertEquals("new-hash", savedUser().getPassword());
    }

    @Test
    void rejectsAPhoneUsedByAnotherAccountInAnyFormat() {
        when(repository.findAllByPhone("0612345678")).thenReturn(List.of(driver(5L, true)));

        var error = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "+212 6 12 34 56 78", "admin123", "")));

        assertEquals("Ce numéro est déjà utilisé par un autre compte.", error.getMessage());
        verify(repository, never()).save(any());
    }

    @Test
    void rejectsAPhoneOfADisabledDriver() {
        when(repository.findAllByPhone("0612345678")).thenReturn(List.of(driver(5L, false)));

        var error = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "0612345678", "admin123", "")));

        assertEquals("Ce numéro est déjà utilisé par un autre compte.", error.getMessage());
        verify(repository, never()).save(any());
    }

    @Test
    void rejectsAWrongCurrentPasswordBeforeAnyOtherCheck() {
        when(encoder.matches("wrong", "old-hash")).thenReturn(false);
        when(repository.findAllByPhone("0612345678")).thenReturn(List.of(driver(5L, true)));

        var error = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "0612345678", "wrong", "")));

        assertEquals("Mot de passe actuel incorrect.", error.getMessage());
        verify(repository, never()).findAllByPhone(anyString());
        verify(repository, never()).save(any());
    }

    @Test
    void rejectsAMissingCurrentPassword() {
        var error = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "0600000000", null, "")));

        assertEquals("Mot de passe actuel incorrect.", error.getMessage());
        verify(repository, never()).save(any());
    }

    @Test
    void rejectsBlankNameBlankPhoneAndShortPassword() {
        var blankName = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("  ", "0600000000", "admin123", "")));
        var blankPhone = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "  ", "admin123", "")));
        var shortPassword = assertThrows(IllegalArgumentException.class,
                () -> service.update(1L, new AccountUpdateRequest("Administrateur", "0600000000", "admin123", "12345")));

        assertEquals("Le nom est obligatoire.", blankName.getMessage());
        assertEquals("Le téléphone est obligatoire.", blankPhone.getMessage());
        assertEquals("Le nouveau mot de passe doit contenir au moins 6 caractères.", shortPassword.getMessage());
        verify(repository, never()).save(any());
    }

    @Test
    void getProfileReturnsTheConnectedAccount() {
        UserDto profile = service.getProfile(1L);

        assertEquals("0600000000", profile.phone());
        assertEquals(Role.ADMIN, profile.role());
    }

    private UserEntity savedUser() {
        ArgumentCaptor<UserEntity> saved = ArgumentCaptor.forClass(UserEntity.class);
        verify(repository).save(saved.capture());
        return saved.getValue();
    }

    private UserEntity driver(Long id, boolean active) {
        return new UserEntity(id, "Livreur", "0612345678", "driver-hash", Role.DRIVER, active);
    }
}
