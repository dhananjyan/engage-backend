import { Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { AxiosRequestConfig, AxiosResponse } from 'axios';
import { Observable } from 'rxjs';
import { RequestContextStore } from '../context/context.store';

@Injectable()
export class HttpClientService {
  constructor(
    private readonly httpService: HttpService,
    private readonly contextStore: RequestContextStore,
  ) {
    this.httpService.axiosRef.interceptors.request.use((config) => {
      const context = this.contextStore.get();
      config.headers = (config.headers || {}) as any;

      if (context) {
        if (context.requestId) {
          config.headers['x-request-id'] = context.requestId;
        }
        if (context.timestamp) {
          config.headers['x-timestamp'] = context.timestamp;
        }
        if (context.tenantId) {
          config.headers['x-tenant-id'] = context.tenantId;
        }
      }

      const internalApiKey = process.env['INTERNAL_API_KEY'];
      if (internalApiKey) {
        config.headers['x-internal-api-key'] = internalApiKey;
      }

      return config;
    });
  }

  get<T = any>(url: string, config?: AxiosRequestConfig): Observable<AxiosResponse<T>> {
    return this.httpService.get<T>(url, config);
  }

  post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Observable<AxiosResponse<T>> {
    return this.httpService.post<T>(url, data, config);
  }

  put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Observable<AxiosResponse<T>> {
    return this.httpService.put<T>(url, data, config);
  }

  patch<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Observable<AxiosResponse<T>> {
    return this.httpService.patch<T>(url, data, config);
  }

  delete<T = any>(url: string, config?: AxiosRequestConfig): Observable<AxiosResponse<T>> {
    return this.httpService.delete<T>(url, config);
  }
}
