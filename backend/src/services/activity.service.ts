import { activityRepository } from '../repositories/activity.repository';
import { ICreateActivityDto } from '../interfaces/activity.interface';
import { afterSave } from '../utils/after-save.utils';

/** The project's activity log, in MongoDB: each entry describes a change already saved in PostgreSQL. */
export const activityLog = {
  /** An entry that cannot be written (MongoDB down, say) is logged as an error, and the request still succeeds. */
  record: (entry: ICreateActivityDto): Promise<void> =>
    afterSave(`Activity entry ${entry.action}`, () => activityRepository.create(entry)),
};
