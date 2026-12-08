import { SetMetadata } from '@nestjs/common';

export const MODULE_ACCESS_PARAM_KEY = 'module_access_param';

export interface ModuleAccessParamOptions {
  paramName: string;
  type: 'module' | 'lesson';
}

export const ModuleAccessParam = (options: ModuleAccessParamOptions) =>
  SetMetadata(MODULE_ACCESS_PARAM_KEY, options);
