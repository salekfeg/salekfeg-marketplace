import { ArrayMaxSize, ArrayUnique, IsArray, IsIn } from 'class-validator';
import { ALLERGEN_CODES } from '../common/allergens.js';

// The ONLY thing sent when setting a dish's allergens: the list of allergen codes it contains.
// An empty list means "none of the 14", which is a real answer and not the same as "not filled in".
// Unknown codes, repeats and any other field are refused by the validation pipe.
export class SetAllergensDto {
  @IsArray()
  @ArrayMaxSize(14)
  @ArrayUnique()
  @IsIn(ALLERGEN_CODES, { each: true })
  allergens!: string[];
}