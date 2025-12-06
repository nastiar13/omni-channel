import { Model } from 'mongoose';
import { IContact, ContactModel } from '../schema';

export class ContactRepository {
    private model: Model<IContact>;

    constructor() {
        this.model = ContactModel;
    }

    async create(data: Partial<IContact>): Promise<IContact> {
        return this.model.create(data);
    }

    async findById(id: string): Promise<IContact | null> {
        return this.model.findById(id);
    }

    async findByPhone(tenantId: string, phone: string): Promise<IContact | null> {
        return this.model.findOne({ tenantId, phone });
    }

    async update(id: string, data: Partial<IContact>): Promise<IContact | null> {
        return this.model.findByIdAndUpdate(id, data, { new: true });
    }
}
