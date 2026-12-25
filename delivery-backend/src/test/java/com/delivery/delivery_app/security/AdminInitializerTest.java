package com.delivery.delivery_app.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.delivery.delivery_app.entity.UserEntity;
import com.delivery.delivery_app.enums.Role;
import com.delivery.delivery_app.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;

class AdminInitializerTest {
    private final UserRepository repository = mock(UserRepository.class);
    private final PasswordEncoder encoder = mock(PasswordEncoder.class);

    @Test
    void doesNotCreateADefaultAdminWhenAnAdminAlreadyExistsUnderAnotherPhone() throws Exception {
        // The admin changed their phone: no account carries the bootstrap phone any more.
        when(repository.existsByRole(Role.ADMIN)).thenReturn(true);

        runInitializer();

        verify(repository, never()).save(any());
    }

    @Test
    void createsTheDefaultAdminOnAnEmptyDatabase() throws Exception {
        when(repository.existsByRole(Role.ADMIN)).thenReturn(false);
        when(encoder.encode("admin123")).thenReturn("hash");

        runInitializer();

        ArgumentCaptor<UserEntity> saved = ArgumentCaptor.forClass(UserEntity.class);
        verify(repository).save(saved.capture());
        assertEquals("Administrateur", saved.getValue().getName());
        assertEquals("0600000000", saved.getValue().getPhone());
        assertEquals("hash", saved.getValue().getPassword());
        assertEquals(Role.ADMIN, saved.getValue().getRole());
        assertTrue(saved.getValue().isActive());
    }

    private void runInitializer() throws Exception {
        new AdminInitializer().createInitialAdmin(repository, encoder, "0600000000", "admin123").run(null);
    }
}
