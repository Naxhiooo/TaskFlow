import { activityRepository } from '../repositories/activity.repository';
import { ICreateActivityDto } from '../interfaces/activity.interface';
import { afterSave } from '../utils/after-save.utils';

/** The project's activity log, in MongoDB: each entry describes a change already saved in PostgreSQL. */
export const activityLog = {
  /** An entry that cannot be written (MongoDB down, say) is logged as an error, and the request still succeeds. */
  record: (entry: ICreateActivityDto): Promise<void> =>
    afterSave(`Activity entry ${entry.action}`, () => activityRepository.create(entry)),

  /** The entries of a change to several tasks at once, in one write; the same if it fails. */
  recordMany: async (entries: ICreateActivityDto[]): Promise<void> => {
    if (!entries.length) return;
    await afterSave(`${entries.length} activity entries`, () => activityRepository.createMany(entries));
  },
};
