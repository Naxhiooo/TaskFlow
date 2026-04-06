import mongoose from 'mongoose';
import { env } from './env.config';

export const connectMongo = async (): Promise<void> => {
  await mongoose.connect(env.mongo.uri);
};

export const disconnectMongo = async (): Promise<void> => {
  await mongoose.disconnect();
};
