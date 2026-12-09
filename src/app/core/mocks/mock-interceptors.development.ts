import { HttpInterceptorFn } from '@angular/common/http';

import { environment } from '../../../environments/environment';
import { mockApiInterceptor } from './mock-api.interceptor';

/** Dev: mock API, jeśli `environment.useMocks` (patrz `mock-interceptors.ts`). */
export const mockInterceptors: HttpInterceptorFn[] = environment.useMocks
  ? [mockApiInterceptor]
  : [];
