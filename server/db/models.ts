// Mongoose models. Every document carries userId so all queries are scoped to one user.
import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const { ObjectId } = Schema.Types;

const userSchema = new Schema({
  googleId: { type: String, required: true, unique: true },
  name: String,
  email: { type: String, index: true },
  profileImage: String,
  theme: { type: String, default: 'dark' },
  createdAt: { type: Date, default: Date.now },
});

const conversationSchema = new Schema(
  {
    userId: { type: ObjectId, required: true },
    title: { type: String, required: true },
    companyName: String,
    companyLogo: String,
    documentType: String,
    documentTitle: String,
    documentId: { type: ObjectId },
    grade: String,
    score: Number,
    summary: String,
    analysisStatus: { type: String, default: 'complete' },
    manualOrder: { type: Number, default: 0 },
  },
  { timestamps: true },
);
conversationSchema.index({ userId: 1, updatedAt: -1 });
conversationSchema.index({ userId: 1, manualOrder: 1 });

const pageSchema = new Schema({ pageNumber: Number, text: String, width: Number, height: Number }, { _id: false });
const documentSchema = new Schema({
  userId: { type: ObjectId, required: true },
  conversationId: { type: ObjectId, required: true },
  originalFileName: String,
  storageReference: String, // path relative to server.uploadDir — PDFs are NOT stored in MongoDB
  fileSize: Number,
  mimeType: String,
  extractedText: String,
  pages: [pageSchema],
  uploadedAt: { type: Date, default: Date.now },
});
documentSchema.index({ userId: 1, conversationId: 1 });

const rectSchema = new Schema({ x: Number, y: Number, w: Number, h: Number }, { _id: false });
const findingSchema = new Schema({
  userId: { type: ObjectId, required: true },
  conversationId: { type: ObjectId, required: true },
  title: String,
  description: String,
  originalText: String,
  category: String,
  classification: String,
  severity: String,
  pageNumber: Number,
  section: String,
  textStartOffset: Number,
  textEndOffset: Number,
  boundingBox: { type: new Schema({ pageWidth: Number, pageHeight: Number, rects: [rectSchema] }, { _id: false }), default: null },
  isTop: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now },
});
findingSchema.index({ conversationId: 1, pageNumber: 1 });
findingSchema.index({ userId: 1, isTop: 1 });

const referenceSchema = new Schema({ id: Number, pageNumber: Number, quote: String, verified: Boolean }, { _id: false });
const messageSchema = new Schema({
  userId: { type: ObjectId, required: true },
  conversationId: { type: ObjectId, required: true },
  role: { type: String, enum: ['user', 'assistant'] },
  content: String,
  references: [referenceSchema],
  insufficient: Boolean,
  createdAt: { type: Date, default: Date.now },
});
messageSchema.index({ conversationId: 1, createdAt: 1 });

const preferencesSchema = new Schema({
  userId: { type: ObjectId, required: true, unique: true },
  conversationSortMode: { type: String }, // unset → config.ui.defaultSort
  manualConversationOrder: [String],
  theme: { type: String }, // unset → config.app.defaultTheme
  model: { type: String }, // unset → config.model.provider
  sidebarWidth: { type: Number }, // % of the window; unset → config.ui.sidebarWidth
  documentPanelWidth: { type: Number }, // % of the window; unset → config.ui.documentPanelWidth
  updatedAt: { type: Date, default: Date.now },
});

export const User = mongoose.model('User', userSchema);
export const Conversation = mongoose.model('Conversation', conversationSchema);
export const DocumentModel = mongoose.model('Document', documentSchema);
export const FindingModel = mongoose.model('Finding', findingSchema);
export const MessageModel = mongoose.model('Message', messageSchema);
export const UserPreferences = mongoose.model('UserPreferences', preferencesSchema);

export type ConversationDoc = InferSchemaType<typeof conversationSchema> & { _id: mongoose.Types.ObjectId; createdAt: Date; updatedAt: Date };
export type FindingDoc = InferSchemaType<typeof findingSchema> & { _id: mongoose.Types.ObjectId };
