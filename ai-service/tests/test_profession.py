import unittest
from pipeline.profession import Reader

class ProfessionReaderTests(unittest.TestCase):
    def setUp(self): self.reader = Reader()

    def test_job_details_and_side_role(self):
        r = self.reader.read("I'm a senior software engineer at Careem, full-time. I also do freelance graphic design.")
        self.assertEqual(r["title"], "Software engineer")
        self.assertEqual(r["occupations"][0]["seniority"], "Senior")
        self.assertEqual(r["occupations"][0]["org"], "Careem")
        self.assertTrue(any(o["title"] == "Designer" and o["side"] and o["employment"] == "Freelance" for o in r["occupations"]))

    def test_student_field_level_and_institution(self):
        r = self.reader.read("I'm a 3rd year computer science student at FAST University.")
        o = r["occupations"][0]
        self.assertEqual(o["title"], "Computer science student")
        self.assertEqual(o["field"], "Computer science")
        self.assertEqual(o["level"], "3rd year")
        self.assertEqual(o["org_kind"], "institution")

    def test_third_person_is_ignored(self):
        r = self.reader.read("My sister is a doctor and I'm a nurse.")
        self.assertEqual(r["title"], "Nurse")
        self.assertNotIn("Doctor", r["professions"])

    def test_profile_profession_preserves_specific_title_not_broad_family(self):
        self.assertEqual(self.reader.read("I work as a data analyst.")["profession"], "Data analyst")
        self.assertEqual(self.reader.read("I'm a product manager.")["profession"], "Product manager")

    def test_desired_student_roommate_is_not_self_profession(self):
        r = self.reader.read("I'm looking for a student roommate, I'm a software developer.")
        self.assertEqual(r["title"], "Software developer")
        self.assertNotIn("Student", r["professions"])

if __name__ == "__main__": unittest.main()
