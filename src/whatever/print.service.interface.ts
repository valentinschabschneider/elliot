import { Response } from 'express';
import { PrintStep } from '../pagedjs/print-step.enum';
import { PrintOptions } from './print-options.interface';

export interface IPrintService {
  print(
    options: PrintOptions,
    currentStepCallback: (step: PrintStep) => void,
  ): Promise<any>;
  createResponse(data: any, response: Response): any;
}
