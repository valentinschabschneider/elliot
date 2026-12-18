import { BadRequestException } from '@nestjs/common';

/** An offline print can't load anything, so it only works with complete HTML. */
export function assertOfflineInput({
  offline,
  url,
  additionalScripts,
}: {
  offline: boolean;
  url?: string;
  additionalScripts?: string[];
}): void {
  if (!offline) return;

  if (url !== undefined) {
    throw new BadRequestException("You can't print a url offline.");
  }

  if (additionalScripts?.length > 0) {
    throw new BadRequestException(
      "You can't use additional scripts offline, include them in the html.",
    );
  }
}
