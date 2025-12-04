import { Model } from 'mongoose';
import { IUser, UserModel } from '../schema';

export class UserRepository {
    private model: Model<IUser>;

    constructor() {
        this.model = UserModel;
    }

    async create(data: Partial<IUser>): Promise<IUser> {
        return this.model.create(data);
    }

    async findByEmail(email: string): Promise<IUser | null> {
        return this.model.findOne({ email });
    }

    async findById(id: string): Promise<IUser | null> {
        return this.model.findById(id);
    }
}
