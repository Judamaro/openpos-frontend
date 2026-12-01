// SPDX-License-Identifier: AGPL-3.0-or-later
import { Routes } from '@angular/router';
import { permissionGuard } from '@core/auth/guards';
import { PosStore } from './state/pos.store';
import { ScannerService } from './state/scanner.service';

export const POS_ROUTES: Routes = [
  {
    path: '',
    canActivate: [permissionGuard('sales.create')],
    providers: [PosStore, ScannerService],
    loadComponent: () => import('./pages/pos.page').then((m) => m.PosPage),
  },
];
