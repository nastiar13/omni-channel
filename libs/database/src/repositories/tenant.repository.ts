import { Model } from 'mongoose';
import { ITenant, TenantModel } from '../schema';

export class TenantRepository {
    private model: Model<ITenant>;

    constructor() {
        this.model = TenantModel;
    }

    async create(data: Partial<ITenant>): Promise<ITenant> {
        return this.model.create(data);
    }

    async findById(id: string): Promise<ITenant | null> {
        return this.model.findById(id);
    }
}
