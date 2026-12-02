// SPDX-License-Identifier: AGPL-3.0-or-later
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { ConfirmationService, MessageService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { routes } from './app.routes';
import { HTTP_INTERCEPTORS_CHAIN } from '@core/http';
import { FocusReturnService } from '@core/a11y/focus-return.service';
import { SessionService } from '@core/auth/session.service';
import { BusinessSettingsLoader } from '@core/settings/business-settings.loader';
import { HeartbeatService } from '@core/terminal/heartbeat.service';
import { IdleLockService } from '@core/terminal/idle-lock.service';
import { LanguageService } from '@core/i18n/language.service';
import { TranslocoHttpLoader } from '@core/i18n/transloco-loader';
import { DARK_MODE_CLASS, OpenPosPreset } from '@core/theme/openpos-preset';
import { ThemeService } from '@core/theme/theme.service';
import { PRIMEUI_LICENSE } from '@env/primeui-license';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_CHAIN)),
    provideTransloco({
      config: {
        availableLangs: ['es', 'en'],
        defaultLang: 'es',
        fallbackLang: 'es',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
    providePrimeNG({
      // Key injected at build time from PRIMEUI_LICENSE (see scripts/primeui-license.mjs).
      license: PRIMEUI_LICENSE || undefined,
      theme: {
        preset: OpenPosPreset,
        options: {
          darkModeSelector: `.${DARK_MODE_CLASS}`,
          cssLayer: { name: 'primeng', order: 'app-base, primeng, app' },
        },
      },
    }),
    MessageService,
    ConfirmationService,
    provideAppInitializer(() => {
      inject(ThemeService); // applies the persisted theme before first paint
      const translations = inject(LanguageService).init();
      inject(FocusReturnService); // restores keyboard focus when a modal closes
      inject(HeartbeatService);
      inject(IdleLockService);
      inject(BusinessSettingsLoader); // loads currency/locale/timezone once a session starts
      // Restore the session from the stored refresh token before the router runs the guards.
      return Promise.all([translations, inject(SessionService).restore()]).then(() => undefined);
    }),
  ],
};
